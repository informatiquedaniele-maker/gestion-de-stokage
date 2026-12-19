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
 * Accepte ou refuse une demande d'accès (vérifié côté serveur via RPC is_admin()).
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
