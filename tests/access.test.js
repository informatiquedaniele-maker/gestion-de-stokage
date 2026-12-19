import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  ADMIN_EMAILS,
  isAdminEmail,
  fetchMyAccess,
  fetchPendingAccessRequests,
  decideAccessRequest,
} from '../src/services/access.js';
import { renderAdminView, renderAccessBlockedScreen } from '../src/ui/adminView.js';

describe('Administration & validation des utilisateurs', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>';
  });

  it('reconnaît uniquement les deux emails administrateurs', () => {
    expect(ADMIN_EMAILS).toContain('bambalineservice2020@gmail.com');
    expect(ADMIN_EMAILS).toContain('informatiquedaniele@gmail.com');
    expect(isAdminEmail('Bambalineservice2020@gmail.com')).toBe(true);
    expect(isAdminEmail('INFORMATIQUEDANIELE@GMAIL.COM')).toBe(true);
    expect(isAdminEmail('client@exemple.fr')).toBe(false);
  });

  it('définit la sécurité serveur et la migration des utilisateurs existants dans schema.sql', () => {
    const sql = fs.readFileSync(path.resolve(process.cwd(), 'supabase', 'schema.sql'), 'utf-8');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.demandes_acces');
    expect(sql).toContain('bambalineservice2020@gmail.com');
    expect(sql).toContain('informatiquedaniele@gmail.com');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.is_admin()');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.has_valid_access()');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.lister_demandes_acces()');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.decider_demande_acces');
    expect(sql).toContain('public.has_valid_access()');
    expect(sql).toContain('ON CONFLICT (user_id) DO UPDATE');
  });

  it('vérifie l’accès utilisateur via la RPC serveur verifier_mon_acces', async () => {
    const client = {
      rpc: vi.fn().mockResolvedValue({
        data: { user_id: 'u1', email: 'nouveau@exemple.fr', role: 'utilisateur', statut: 'en_attente' },
        error: null,
      }),
    };

    const access = await fetchMyAccess(client, { id: 'u1', email: 'nouveau@exemple.fr' });
    expect(client.rpc).toHaveBeenCalledWith('verifier_mon_acces');
    expect(access.statut).toBe('en_attente');
    expect(access.isAdmin).toBe(false);
    expect(access.hasAccess).toBe(false);
  });

  it('liste et valide/refuse les demandes côté administrateur via RPC serveur', async () => {
    const client = {
      rpc: vi
        .fn()
        .mockResolvedValueOnce({
          data: [
            { user_id: 'u2', email: 'attente@exemple.fr', statut: 'en_attente', date_demande: '2026-12-19T10:00:00Z' },
            { user_id: 'u3', email: 'ok@exemple.fr', statut: 'accepte', date_demande: '2026-12-18T10:00:00Z' },
          ],
          error: null,
        })
        .mockResolvedValueOnce({
          data: { user_id: 'u2', statut: 'accepte' },
          error: null,
        }),
    };

    const pending = await fetchPendingAccessRequests(client);
    expect(pending).toHaveLength(1);
    expect(pending[0].email).toBe('attente@exemple.fr');

    const updated = await decideAccessRequest(client, 'u2', 'accepte');
    expect(client.rpc).toHaveBeenLastCalledWith('decider_demande_acces', {
      p_user_id: 'u2',
      p_statut: 'accepte',
    });
    expect(updated.statut).toBe('accepte');
  });

  it('affiche le message exact pour un compte en attente et bloque la page Administration aux non-admins', () => {
    const root = document.getElementById('root');

    renderAccessBlockedScreen(root, {
      statut: 'en_attente',
      email: 'nouveau@exemple.fr',
      onRefresh: vi.fn(),
      onLogout: vi.fn(),
    });
    expect(root.textContent).toContain(
      'Votre demande est en attente de validation par un administrateur.'
    );

    renderAdminView(root, { isAdmin: false, pendingAccessRequests: [] }, { onDecide: vi.fn() });
    expect(root.textContent).toContain('Accès refusé');
  });

  it('affiche la liste des demandes avec Accepter et Refuser pour un administrateur et place l’onglet entre Historique et Paramètres', () => {
    const root = document.getElementById('root');
    const onDecide = vi.fn();

    renderAdminView(
      root,
      {
        isAdmin: true,
        pendingAccessRequests: [
          { user_id: 'u-wait', email: 'client@exemple.fr', date_demande: '2026-12-19T15:00:00Z' },
        ],
      },
      { onDecide }
    );

    expect(root.textContent).toContain('client@exemple.fr');
    const acceptBtn = root.querySelector('[data-accept-user="u-wait"]');
    const refuseBtn = root.querySelector('[data-refuse-user="u-wait"]');
    expect(acceptBtn.textContent.trim()).toBe('Accepter');
    expect(refuseBtn.textContent.trim()).toBe('Refuser');

    acceptBtn.click();
    expect(onDecide).toHaveBeenCalledWith('u-wait', 'accepte');

    const mainJs = fs.readFileSync(path.resolve(process.cwd(), 'src', 'main.js'), 'utf-8');
    const idxHistory = mainJs.indexOf('data-route="history"');
    const idxAdmin = mainJs.indexOf('data-route="admin"');
    const idxSettings = mainJs.indexOf('data-route="settings"');
    expect(idxHistory).toBeGreaterThan(-1);
    expect(idxAdmin).toBeGreaterThan(idxHistory);
    expect(idxSettings).toBeGreaterThan(idxAdmin);
  });
});
