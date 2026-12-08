import { enqueueOperation, isOfflineError } from '../lib/offline.js';

export function validateMovementInput(input, availableStock = 0) {
  const produit_id = String(input?.produit_id || '').trim();
  const type = input?.type === 'sortie' ? 'sortie' : input?.type === 'entree' ? 'entree' : '';
  const quantite = Number(input?.quantite);
  const prix_unitaire = Number(input?.prix_unitaire ?? 0);
  const note = String(input?.note || '').trim();

  if (!produit_id) {
    throw new Error('Veuillez sélectionner un produit.');
  }
  if (!type) {
    throw new Error('Le type de mouvement doit être « Entrée » ou « Sortie ».');
  }
  if (!Number.isFinite(quantite) || quantite <= 0) {
    throw new Error('La quantité doit être strictement supérieure à 0.');
  }
  if (!Number.isFinite(prix_unitaire) || prix_unitaire < 0) {
    throw new Error('Le prix unitaire doit être positif ou nul.');
  }
  if (type === 'sortie' && quantite > Number(availableStock)) {
    throw new Error(
      `Sortie impossible : quantité demandée (${quantite}) supérieure au stock disponible (${availableStock}).`
    );
  }

  let date_mouvement = input?.date_mouvement ? new Date(input.date_mouvement) : new Date();
  if (Number.isNaN(date_mouvement.getTime())) {
    throw new Error('La date du mouvement est invalide.');
  }

  return {
    produit_id,
    type,
    quantite: Math.round(quantite * 100) / 100,
    prix_unitaire: Math.round(prix_unitaire * 100) / 100,
    date_mouvement: date_mouvement.toISOString(),
    note,
  };
}

export async function fetchMovements(client) {
  const { data, error } = await client
    .from('mouvements')
    .select('*, produits(nom, unite, categorie)')
    .order('date_mouvement', { ascending: false });

  if (error) throw error;
  return (data || []).map((m) => ({
    ...m,
    quantite: Number(m.quantite) || 0,
    prix_unitaire: Number(m.prix_unitaire) || 0,
  }));
}

export async function createMovement(client, userId, rawInput, availableStock = 0) {
  const clean = validateMovementInput(rawInput, availableStock);
  const record = {
    id: rawInput.id || crypto.randomUUID(),
    user_id: userId,
    ...clean,
  };

  try {
    const { data, error } = await client
      .from('mouvements')
      .insert(record)
      .select('*, produits(nom, unite, categorie)')
      .single();
    if (error) throw error;
    return { record: data, queued: false };
  } catch (err) {
    if (isOfflineError(err)) {
      enqueueOperation(userId, { entity: 'mouvements', action: 'insert', payload: record });
      return { record, queued: true };
    }
    throw new Error(err?.message || "Impossible d'enregistrer le mouvement.");
  }
}

export async function deleteMovement(client, userId, id) {
  try {
    const { error } = await client
      .from('mouvements')
      .delete()
      .eq('id', id)
      .eq('user_id', userId);
    if (error) throw error;
    return { queued: false };
  } catch (err) {
    if (isOfflineError(err)) {
      enqueueOperation(userId, { entity: 'mouvements', action: 'delete', id });
      return { queued: true };
    }
    throw new Error(err?.message || 'Impossible de supprimer le mouvement.');
  }
}

export function filterMovements(movements = [], filters = {}) {
  const { produitId = '', type = 'all', startDate = '', endDate = '' } = filters;

  const startMs = startDate ? new Date(`${startDate}T00:00:00`).getTime() : null;
  const endMs = endDate ? new Date(`${endDate}T23:59:59.999`).getTime() : null;

  return movements.filter((m) => {
    if (produitId && m.produit_id !== produitId) return false;
    if (type && type !== 'all' && m.type !== type) return false;

    const time = new Date(m.date_mouvement).getTime();
    if (startMs !== null && time < startMs) return false;
    if (endMs !== null && time > endMs) return false;
    return true;
  });
}
