export function translateAuthError(error) {
  const msg = String(error?.message || error || '').toLowerCase();
  if (msg.includes('invalid login credentials')) {
    return 'Email ou mot de passe incorrect.';
  }
  if (msg.includes('email not confirmed')) {
    return 'Veuillez confirmer votre adresse email avant de vous connecter.';
  }
  if (msg.includes('user already registered')) {
    return 'Un compte existe déjà avec cette adresse email.';
  }
  if (msg.includes('password should be at least')) {
    return 'Le mot de passe doit contenir au moins 6 caractères.';
  }
  if (msg.includes('rate limit') || msg.includes('too many requests')) {
    return 'Trop de tentatives. Veuillez patienter quelques instants.';
  }
  if (msg.includes('unable to validate email')) {
    return 'Adresse email invalide.';
  }
  return error?.message || 'Une erreur d’authentification est survenue.';
}

export async function getSession(client) {
  if (!client) return { session: null, user: null };
  const { data, error } = await client.auth.getSession();
  if (error) throw new Error(translateAuthError(error));
  return {
    session: data.session,
    user: data.session?.user ?? null,
  };
}

export async function signInWithEmail(client, { email, password }) {
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw new Error(translateAuthError(error));
  return data;
}

export async function signUpWithEmail(client, { email, password, fullName = '' }) {
  const { data, error } = await client.auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: {
        full_name: fullName.trim(),
        currency: 'EUR',
      },
    },
  });
  if (error) throw new Error(translateAuthError(error));
  return {
    user: data.user,
    session: data.session,
    needsEmailConfirmation: Boolean(data.user && !data.session),
  };
}

export async function sendPasswordReset(client, email, redirectTo) {
  const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
    redirectTo,
  });
  if (error) throw new Error(translateAuthError(error));
}

export async function updatePassword(client, newPassword) {
  const { data, error } = await client.auth.updateUser({
    password: newPassword,
  });
  if (error) throw new Error(translateAuthError(error));
  return data.user;
}

export async function updateUserPreferences(client, metadata) {
  const { data, error } = await client.auth.updateUser({
    data: metadata,
  });
  if (error) throw new Error(translateAuthError(error));
  return data.user;
}

export async function signOutUser(client) {
  const { error } = await client.auth.signOut();
  if (error) throw new Error(translateAuthError(error));
}
