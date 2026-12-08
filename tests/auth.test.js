import { describe, it, expect, vi } from 'vitest';
import {
  signInWithEmail,
  signUpWithEmail,
  sendPasswordReset,
  updatePassword,
  signOutUser,
  translateAuthError,
} from '../src/services/auth.js';

function createMockSupabase() {
  return {
    auth: {
      signInWithPassword: vi.fn(),
      signUp: vi.fn(),
      resetPasswordForEmail: vi.fn(),
      updateUser: vi.fn(),
      signOut: vi.fn(),
      getSession: vi.fn(),
    },
  };
}

describe('Étape 2 — Authentification Supabase', () => {
  it('connecte un utilisateur avec email et mot de passe', async () => {
    const mock = createMockSupabase();
    mock.auth.signInWithPassword.mockResolvedValue({
      data: { user: { id: 'u1', email: 'client@exemple.fr' }, session: { access_token: 'tok' } },
      error: null,
    });

    const res = await signInWithEmail(mock, { email: ' client@exemple.fr ', password: 'secret123' });
    expect(mock.auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'client@exemple.fr',
      password: 'secret123',
    });
    expect(res.user.id).toBe('u1');
  });

  it('traduit les erreurs de connexion en français', async () => {
    const mock = createMockSupabase();
    mock.auth.signInWithPassword.mockResolvedValue({
      data: null,
      error: { message: 'Invalid login credentials' },
    });

    await expect(signInWithEmail(mock, { email: 'a@b.fr', password: 'wrong' })).rejects.toThrow(
      'Email ou mot de passe incorrect.'
    );
    expect(translateAuthError({ message: 'Email not confirmed' })).toContain('confirmer');
  });

  it('inscrit un utilisateur et détecte la confirmation par email', async () => {
    const mock = createMockSupabase();
    mock.auth.signUp.mockResolvedValue({
      data: { user: { id: 'u2' }, session: null },
      error: null,
    });

    const res = await signUpWithEmail(mock, {
      email: 'nouveau@exemple.fr',
      password: 'Password1!',
      fullName: 'Jean Dupont',
    });
    expect(res.needsEmailConfirmation).toBe(true);
    expect(mock.auth.signUp).toHaveBeenCalledWith({
      email: 'nouveau@exemple.fr',
      password: 'Password1!',
      options: { data: { full_name: 'Jean Dupont', currency: 'EUR' } },
    });
  });

  it('envoie un email de réinitialisation et met à jour le mot de passe', async () => {
    const mock = createMockSupabase();
    mock.auth.resetPasswordForEmail.mockResolvedValue({ error: null });
    mock.auth.updateUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
    mock.auth.signOut.mockResolvedValue({ error: null });

    await sendPasswordReset(mock, 'client@exemple.fr', 'https://app.exemple.fr');
    expect(mock.auth.resetPasswordForEmail).toHaveBeenCalledWith('client@exemple.fr', {
      redirectTo: 'https://app.exemple.fr',
    });

    await updatePassword(mock, 'NouveauMdp1!');
    expect(mock.auth.updateUser).toHaveBeenCalledWith({ password: 'NouveauMdp1!' });

    await signOutUser(mock);
    expect(mock.auth.signOut).toHaveBeenCalled();
  });
});
