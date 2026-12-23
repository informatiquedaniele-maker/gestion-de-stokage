export const ADMIN_EMAILS = [
  'bambalineservice2020@gmail.com',
  'informatiquedaniele@gmail.com',
];

export function isAdminEmail(email) {
  return ADMIN_EMAILS.includes(String(email || '').trim().toLowerCase());
}

/**
 * Récupère et garantit le statut d'accès côté serveur (Supabase) pour l'utilisateur connecté.
 */
export async function fetchMyAccess(client, user) {
  if (!client || !user) {
    return { role: 'utilisateur', statut: 'en_attente', isAdmin: false, hasAccess: false };
  }

  const { data, error } = await client.rpc('verifier_mon_acces');
  if (!error && data) {
    const role = data.role || 'utilisateur';
    const statut = data.statut || 'en_attente';
    const isAdmin = role === 'administrateur' && statut === 'accepte';
    return {
      ...data,
      isAdmin,
      hasAccess: statut === 'accepte' || isAdmin,
    };
  }

  // Repli sur la table protégée par RLS si la fonction RPC retourne une erreur réseau
  const { data: row, error: selectErr } = await client
    .from('demandes_acces')
    .select('*')
    .eq('user_id', user.id)
    .maybeSingle();

  if (selectErr) {
    throw selectErr;
  }

  if (row) {
    const isAdmin = row.role === 'administrateur' && row.statut === 'accepte';
    return {
      ...row,
      isAdmin,
      hasAccess: row.statut === 'accepte' || isAdmin,
    };
  }

  // Aucune fiche existante : création côté base (en_attente par défaut, accepte uniquement si admin vérifié par RLS)
  const adminByEmail = isAdminEmail(user.email);
  const { data: inserted, error: insertErr } = await client
    .from('demandes_acces')
    .insert({
      user_id: user.id,
      email: user.email || '',
      role: adminByEmail ? 'administrateur' : 'utilisateur',
      statut: adminByEmail ? 'accepte' : 'en_attente',
    })
    .select()
    .single();

  if (insertErr) throw insertErr;

  const isAdmin = inserted.role === 'administrateur' && inserted.statut === 'accepte';
  return {
    ...inserted,
    isAdmin,
    hasAccess: inserted.statut === 'accepte' || isAdmin,
  };
}

/**
 * Liste les demandes en attente (vérifié côté serveur via RPC is_admin()).
 */
export async function fetchPendingAccessRequests(client) {
  const { data, error } = await client.rpc('lister_demandes_acces');
  if (error) {
    throw new Error(error.message || 'Accès administrateur requis.');
  }
  return (data || []).filter((r) => r.statut === 'en_attente');
}

/**
 * Liste tous les utilisateurs du site avec leur statut, date d'inscription et accès stock partagé.
 */
export async function fetchAllUsersAdmin(client) {
  const { data, error } = await client.rpc('lister_utilisateurs_admin');
  if (error) {
    throw new Error(error.message || 'Accès administrateur requis.');
  }
  return data || [];
}

/**
 * Accepte ou refuse (ou retire l'accès à) un utilisateur (vérifié côté serveur via RPC is_admin()).
 */
export async function decideAccessRequest(client, targetUserId, decision) {
  if (decision !== 'accepte' && decision !== 'refuse') {
    throw new Error('Décision invalide.');
  }
  const { data, error } = await client.rpc('decider_demande_acces', {
    p_user_id: targetUserId,
    p_statut: decision,
  });
  if (error) {
    throw new Error(error.message || 'Impossible de mettre à jour cette demande.');
  }
  return data;
}

/**
 * Définit le niveau d'accès au stock de l'administrateur courant pour un utilisateur accepté.
 */
export async function setSharedStockAccess(client, targetUserId, niveau) {
  if (!['aucun', 'lecture_seule', 'lecture_modification'].includes(niveau)) {
    throw new Error("Niveau d'accès invalide.");
  }
  const { data, error } = await client.rpc('definir_acces_stock_partage', {
    p_user_id: targetUserId,
    p_niveau: niveau,
  });
  if (error) {
    throw new Error(error.message || "Impossible de modifier l'accès au stock.");
  }
  return data;
}

/**
 * Récupère les accès partagés accordés à l'utilisateur connecté.
 */
export async function fetchMySharedStocks(client, userId = null) {
  const { data, error } = await client.rpc('mes_acces_stocks_partages');
  if (!error && Array.isArray(data)) {
    return data.filter(
      (s) => s.niveau === 'lecture_seule' || s.niveau === 'lecture_modification'
    );
  }

  // Repli sur lecture directe protégée par RLS si la RPC échoue ou n'est pas encore en cache
  if (userId) {
    const { data: rows, error: tableErr } = await client
      .from('acces_stock_partage')
      .select('admin_id, niveau')
      .eq('user_id', userId)
      .in('niveau', ['lecture_seule', 'lecture_modification']);

    if (!tableErr && Array.isArray(rows)) {
      return rows.map((r) => ({
        admin_id: r.admin_id,
        admin_email: 'Administrateur',
        niveau: r.niveau,
      }));
    }
  }

  if (error) {
    throw new Error(error.message || 'Impossible de vérifier les accès partagés.');
  }
  return [];
}

/**
 * Charge le stock et les mouvements d'un administrateur spécifique (séparé du stock personnel).
 */
export async function fetchSharedAdminStock(client, adminId) {
  if (!client || !adminId) return { products: [], movements: [] };

  const [stockRes, movRes] = await Promise.all([
    client
      .from('stock_produits')
      .select('*')
      .eq('user_id', adminId)
      .order('date_creation', { ascending: false }),
    client
      .from('mouvements')
      .select('*, produits(nom, unite, categorie)')
      .eq('user_id', adminId)
      .order('date_mouvement', { ascending: false }),
  ]);

  if (stockRes.error) throw stockRes.error;
  if (movRes.error) throw movRes.error;

  return {
    products: (stockRes.data || []).map((row) => ({
      ...row,
      prix_unitaire: Number(row.prix_unitaire) || 0,
      seuil_alerte: Number(row.seuil_alerte) || 0,
      total_entrees: Number(row.total_entrees) || 0,
      total_sorties: Number(row.total_sorties) || 0,
      quantite_restante: Number(row.quantite_restante) || 0,
      valeur_stock: Number(row.valeur_stock) || 0,
    })),
    movements: (movRes.data || []).map((m) => ({
      ...m,
      quantite: Number(m.quantite) || 0,
      prix_unitaire: Number(m.prix_unitaire) || 0,
    })),
  };
}
