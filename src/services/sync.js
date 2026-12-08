import { loadSyncQueue, saveSyncQueue } from '../lib/offline.js';
import { buildCsv, parseCsv } from '../lib/format.js';

/**
 * Rejoue la file d'attente hors ligne vers Supabase dès que la connexion revient.
 */
export async function flushSyncQueue(client, userId) {
  if (!client || !userId) return { synced: 0, remaining: 0, errors: [] };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const q = loadSyncQueue(userId);
    return { synced: 0, remaining: q.length, errors: [] };
  }

  const queue = loadSyncQueue(userId);
  if (queue.length === 0) return { synced: 0, remaining: 0, errors: [] };

  const remaining = [];
  const errors = [];
  let synced = 0;

  for (let i = 0; i < queue.length; i += 1) {
    const op = queue[i];
    try {
      if (op.entity === 'produits') {
        if (op.action === 'insert') {
          const { error } = await client.from('produits').upsert(op.payload, { onConflict: 'id' });
          if (error) throw error;
        } else if (op.action === 'update') {
          const { error } = await client
            .from('produits')
            .update(op.payload)
            .eq('id', op.id)
            .eq('user_id', userId);
          if (error) throw error;
        } else if (op.action === 'delete') {
          const { error } = await client
            .from('produits')
            .delete()
            .eq('id', op.id)
            .eq('user_id', userId);
          if (error) throw error;
        }
      } else if (op.entity === 'mouvements') {
        if (op.action === 'insert') {
          const { error } = await client.from('mouvements').upsert(op.payload, { onConflict: 'id' });
          if (error) throw error;
        } else if (op.action === 'delete') {
          const { error } = await client
            .from('mouvements')
            .delete()
            .eq('id', op.id)
            .eq('user_id', userId);
          if (error) throw error;
        }
      }
      synced += 1;
    } catch (err) {
      errors.push(err?.message || 'Erreur de synchronisation');
      remaining.push(op);
    }
  }

  saveSyncQueue(userId, remaining);
  return { synced, remaining: remaining.length, errors };
}

export function exportStockToJson(products, movements, currency) {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      currency,
      produits: products.map((p) => ({
        id: p.id,
        nom: p.nom,
        categorie: p.categorie,
        prix_unitaire: p.prix_unitaire,
        unite: p.unite,
        seuil_alerte: p.seuil_alerte,
        date_creation: p.date_creation,
      })),
      mouvements: movements.map((m) => ({
        id: m.id,
        produit_id: m.produit_id,
        type: m.type,
        quantite: m.quantite,
        prix_unitaire: m.prix_unitaire,
        date_mouvement: m.date_mouvement,
        note: m.note || '',
      })),
    },
    null,
    2
  );
}

export function exportStockToCsv(products) {
  const headers = [
    'Nom',
    'Catégorie',
    'Quantité restante',
    'Unité',
    'Prix unitaire',
    'Valeur en stock',
    "Seuil d'alerte",
  ];
  const rows = products.map((p) => [
    p.nom,
    p.categorie,
    p.quantite_restante,
    p.unite,
    p.prix_unitaire,
    p.valeur_stock,
    p.seuil_alerte,
  ]);
  return buildCsv(headers, rows);
}

/**
 * Importe des données JSON ou CSV dans Supabase pour l'utilisateur courant.
 */
export async function importStockData(client, userId, fileName, content) {
  if (!client || !userId) throw new Error('Connexion requise pour importer des données.');

  const lower = fileName.toLowerCase();
  if (lower.endsWith('.json')) {
    const parsed = JSON.parse(content);
    const produits = Array.isArray(parsed.produits) ? parsed.produits : [];
    const mouvements = Array.isArray(parsed.mouvements) ? parsed.mouvements : [];

    const idMap = new Map();
    let importedProducts = 0;
    let importedMovements = 0;

    for (const p of produits) {
      if (!p.nom) continue;
      const newId = crypto.randomUUID();
      if (p.id) idMap.set(p.id, newId);
      const { error } = await client.from('produits').insert({
        id: newId,
        user_id: userId,
        nom: String(p.nom).trim(),
        categorie: String(p.categorie || 'Autre').trim(),
        prix_unitaire: Math.max(0, Number(p.prix_unitaire) || 0),
        unite: String(p.unite || 'pièce').trim(),
        seuil_alerte: Math.max(0, Number(p.seuil_alerte) || 0),
      });
      if (error) throw error;
      importedProducts += 1;
    }

    // Trie chronologique pour que les entrées passent avant les sorties
    const sortedMovements = [...mouvements].sort(
      (a, b) => new Date(a.date_mouvement || 0) - new Date(b.date_mouvement || 0)
    );
    for (const m of sortedMovements) {
      const targetPid = idMap.get(m.produit_id);
      if (!targetPid) continue;
      const { error } = await client.from('mouvements').insert({
        user_id: userId,
        produit_id: targetPid,
        type: m.type === 'sortie' ? 'sortie' : 'entree',
        quantite: Math.max(0.01, Number(m.quantite) || 1),
        prix_unitaire: Math.max(0, Number(m.prix_unitaire) || 0),
        date_mouvement: m.date_mouvement || new Date().toISOString(),
        note: String(m.note || ''),
      });
      if (error) throw error;
      importedMovements += 1;
    }

    return { importedProducts, importedMovements };
  }

  if (lower.endsWith('.csv')) {
    const rows = parseCsv(content);
    if (rows.length < 2) throw new Error('Le fichier CSV ne contient aucune donnée.');
    const header = rows[0].map((h) => h.toLowerCase());
    const idxNom = header.findIndex((h) => h.includes('nom'));
    const idxCat = header.findIndex((h) => h.includes('cat'));
    const idxQty = header.findIndex((h) => h.includes('quant'));
    const idxUnit = header.findIndex((h) => h.includes('unit'));
    const idxPrice = header.findIndex((h) => h.includes('prix'));
    const idxAlert = header.findIndex((h) => h.includes('seuil') || h.includes('alerte'));

    if (idxNom === -1) {
      throw new Error('Colonne « Nom » introuvable dans le fichier CSV.');
    }

    let importedProducts = 0;
    let importedMovements = 0;

    for (const row of rows.slice(1)) {
      const nom = (row[idxNom] || '').trim();
      if (!nom) continue;
      const prix = idxPrice >= 0 ? Math.max(0, Number(String(row[idxPrice]).replace(',', '.')) || 0) : 0;
      const qty = idxQty >= 0 ? Math.max(0, Number(String(row[idxQty]).replace(',', '.')) || 0) : 0;
      const seuil = idxAlert >= 0 ? Math.max(0, Number(String(row[idxAlert]).replace(',', '.')) || 0) : 0;

      const pid = crypto.randomUUID();
      const { error } = await client.from('produits').insert({
        id: pid,
        user_id: userId,
        nom,
        categorie: idxCat >= 0 && row[idxCat] ? row[idxCat] : 'Autre',
        prix_unitaire: prix,
        unite: idxUnit >= 0 && row[idxUnit] ? row[idxUnit] : 'pièce',
        seuil_alerte: seuil,
      });
      if (error) throw error;
      importedProducts += 1;

      if (qty > 0) {
        const { error: mErr } = await client.from('mouvements').insert({
          user_id: userId,
          produit_id: pid,
          type: 'entree',
          quantite: qty,
          prix_unitaire: prix,
          note: 'Import CSV',
        });
        if (mErr) throw mErr;
        importedMovements += 1;
      }
    }

    return { importedProducts, importedMovements };
  }

  throw new Error('Format non supporté. Utilisez un fichier .json ou .csv.');
}
