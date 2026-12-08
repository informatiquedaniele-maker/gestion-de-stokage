import { enqueueOperation, isOfflineError } from '../lib/offline.js';

export const DEFAULT_CATEGORIES = [
  'Alimentation',
  'Boissons',
  'Électronique',
  'Fournitures',
  'Matériel',
  'Vêtements',
  'Santé & Hygiène',
  'Autre',
];

export const DEFAULT_UNITS = ['pièce', 'kg', 'g', 'litre', 'ml', 'boîte', 'carton', 'paquet', 'mètre'];

export function isLowStock(product) {
  const qty = Number(product?.quantite_restante ?? 0);
  const threshold = Number(product?.seuil_alerte ?? 0);
  return threshold > 0 && qty <= threshold;
}

export function validateProductInput(input) {
  const nom = String(input?.nom || '').trim();
  const categorie = String(input?.categorie || 'Autre').trim() || 'Autre';
  const unite = String(input?.unite || 'pièce').trim() || 'pièce';
  const prix_unitaire = Number(input?.prix_unitaire);
  const seuil_alerte = Number(input?.seuil_alerte ?? 0);

  if (!nom) {
    throw new Error('Le nom du produit est obligatoire.');
  }
  if (!Number.isFinite(prix_unitaire) || prix_unitaire < 0) {
    throw new Error('Le prix unitaire doit être un nombre positif ou nul.');
  }
  if (!Number.isFinite(seuil_alerte) || seuil_alerte < 0) {
    throw new Error("Le seuil d'alerte doit être un nombre positif ou nul.");
  }

  return {
    nom,
    categorie,
    unite,
    prix_unitaire: Math.round(prix_unitaire * 100) / 100,
    seuil_alerte: Math.round(seuil_alerte * 100) / 100,
  };
}

export function computeStockProducts(products = [], movements = []) {
  const stats = new Map();
  for (const m of movements) {
    const pid = m.produit_id;
    const current = stats.get(pid) || { entrees: 0, sorties: 0 };
    const q = Number(m.quantite) || 0;
    if (m.type === 'entree') current.entrees += q;
    else if (m.type === 'sortie') current.sorties += q;
    stats.set(pid, current);
  }

  return products.map((p) => {
    const s = stats.get(p.id) || { entrees: 0, sorties: 0 };
    const quantite_restante = Math.round((s.entrees - s.sorties) * 100) / 100;
    const prix = Number(p.prix_unitaire) || 0;
    return {
      ...p,
      prix_unitaire: prix,
      seuil_alerte: Number(p.seuil_alerte) || 0,
      total_entrees: Math.round(s.entrees * 100) / 100,
      total_sorties: Math.round(s.sorties * 100) / 100,
      quantite_restante,
      valeur_stock: Math.round(quantite_restante * prix * 100) / 100,
    };
  });
}

export async function fetchStockProducts(client) {
  const { data, error } = await client
    .from('stock_produits')
    .select('*')
    .order('date_creation', { ascending: false });

  if (error) throw error;
  return (data || []).map((row) => ({
    ...row,
    prix_unitaire: Number(row.prix_unitaire) || 0,
    seuil_alerte: Number(row.seuil_alerte) || 0,
    total_entrees: Number(row.total_entrees) || 0,
    total_sorties: Number(row.total_sorties) || 0,
    quantite_restante: Number(row.quantite_restante) || 0,
    valeur_stock: Number(row.valeur_stock) || 0,
  }));
}

export async function createProduct(client, userId, rawInput) {
  const clean = validateProductInput(rawInput);
  const record = {
    id: rawInput.id || crypto.randomUUID(),
    user_id: userId,
    ...clean,
    date_creation: rawInput.date_creation || new Date().toISOString(),
  };

  try {
    const { data, error } = await client
      .from('produits')
      .insert(record)
      .select()
      .single();
    if (error) throw error;
    return { record: data, queued: false };
  } catch (err) {
    if (isOfflineError(err)) {
      enqueueOperation(userId, { entity: 'produits', action: 'insert', payload: record });
      return { record, queued: true };
    }
    throw new Error(err?.message || 'Impossible de créer le produit.');
  }
}

export async function updateProduct(client, userId, id, rawInput) {
  const clean = validateProductInput(rawInput);

  try {
    const { data, error } = await client
      .from('produits')
      .update(clean)
      .eq('id', id)
      .eq('user_id', userId)
      .select()
      .single();
    if (error) throw error;
    return { record: data, queued: false };
  } catch (err) {
    if (isOfflineError(err)) {
      enqueueOperation(userId, { entity: 'produits', action: 'update', id, payload: clean });
      return { record: { id, user_id: userId, ...clean }, queued: true };
    }
    throw new Error(err?.message || 'Impossible de modifier le produit.');
  }
}

export async function deleteProduct(client, userId, id) {
  try {
    const { error } = await client
      .from('produits')
      .delete()
      .eq('id', id)
      .eq('user_id', userId);
    if (error) throw error;
    return { queued: false };
  } catch (err) {
    if (isOfflineError(err)) {
      enqueueOperation(userId, { entity: 'produits', action: 'delete', id });
      return { queued: true };
    }
    throw new Error(err?.message || 'Impossible de supprimer le produit.');
  }
}
