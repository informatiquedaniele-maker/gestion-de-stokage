import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  ADMIN_EMAILS,
  isAdminEmail,
  fetchMyAccess,
  fetchPendingAccessRequests,
  fetchAllUsersAdmin,
  decideAccessRequest,
  setSharedStockAccess,
  fetchMySharedStocks,
  fetchSharedAdminStock,
} from '../src/services/access.js';
import { renderAdminView, renderAccessBlockedScreen } from '../src/ui/adminView.js';
import { renderAdminStockView } from '../src/ui/adminStockView.js';

describe('Administration, gestion des utilisateurs & stock partagé', () => {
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

  it('fournit un script SQL idempotent sans DROP, DELETE ni TRUNCATE', () => {
    const migrationSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase', 'migration_admin_utilisateurs_partage.sql'),
      'utf-8'
    );
    expect(migrationSql).toContain('CREATE TABLE IF NOT EXISTS public.acces_stock_partage');
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION public.lister_utilisateurs_admin');
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION public.definir_acces_stock_partage');
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION public.mes_acces_stocks_partages');
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION public.can_read_shared_stock');
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION public.can_edit_shared_stock');
    expect(migrationSql).toContain('GRANT SELECT, INSERT, UPDATE ON public.acces_stock_partage TO authenticated');
    expect(migrationSql).toContain('ALTER TABLE public.acces_stock_partage REPLICA IDENTITY FULL');
    expect(migrationSql).not.toMatch(/\bDROP\b/i);
    expect(migrationSql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(migrationSql).not.toMatch(/\bTRUNCATE\b/i);
  });

  it('bascule sur acces_stock_partage en lecture directe si la RPC mes_acces_stocks_partages échoue', async () => {
    const inMock = vi.fn().mockResolvedValue({
      data: [{ admin_id: 'admin-1', niveau: 'lecture_seule' }],
      error: null,
    });
    const eqMock = vi.fn().mockReturnValue({ in: inMock });
    const selectMock = vi.fn().mockReturnValue({ eq: eqMock });
    const client = {
      rpc: vi.fn().mockResolvedValue({ data: null, error: { message: 'RPC unavailable' } }),
      from: vi.fn().mockReturnValue({ select: selectMock }),
    };

    const shares = await fetchMySharedStocks(client, 'user-1');
    expect(client.from).toHaveBeenCalledWith('acces_stock_partage');
    expect(eqMock).toHaveBeenCalledWith('user_id', 'user-1');
    expect(shares).toHaveLength(1);
    expect(shares[0].niveau).toBe('lecture_seule');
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

  it('liste tous les utilisateurs, retire/ré-accepte l’accès et gère le partage côté serveur', async () => {
    const client = {
      rpc: vi
        .fn()
        .mockResolvedValueOnce({
          data: [
            {
              user_id: 'u-ok',
              email: 'client@exemple.fr',
              role: 'utilisateur',
              statut: 'accepte',
              date_inscription: '2026-12-01T10:00:00Z',
              niveau_acces_stock: 'lecture_seule',
            },
          ],
          error: null,
        })
        .mockResolvedValueOnce({
          data: { user_id: 'u-ok', statut: 'refuse' },
          error: null,
        })
        .mockResolvedValueOnce({
          data: { admin_id: 'admin-1', user_id: 'u-ok', niveau: 'lecture_modification' },
          error: null,
        })
        .mockResolvedValueOnce({
          data: [
            { admin_id: 'admin-1', admin_email: 'informatiquedaniele@gmail.com', niveau: 'lecture_seule' },
            { admin_id: 'admin-2', admin_email: 'other@gmail.com', niveau: 'aucun' },
          ],
          error: null,
        }),
    };

    const users = await fetchAllUsersAdmin(client);
    expect(client.rpc).toHaveBeenNthCalledWith(1, 'lister_utilisateurs_admin');
    expect(users).toHaveLength(1);
    expect(users[0].niveau_acces_stock).toBe('lecture_seule');

    const revoked = await decideAccessRequest(client, 'u-ok', 'refuse');
    expect(revoked.statut).toBe('refuse');

    const shared = await setSharedStockAccess(client, 'u-ok', 'lecture_modification');
    expect(client.rpc).toHaveBeenNthCalledWith(3, 'definir_acces_stock_partage', {
      p_user_id: 'u-ok',
      p_niveau: 'lecture_modification',
    });
    expect(shared.niveau).toBe('lecture_modification');

    const myShares = await fetchMySharedStocks(client);
    expect(myShares).toHaveLength(1);
    expect(myShares[0].admin_id).toBe('admin-1');
  });

  it('charge le stock partagé d’un administrateur en filtrant strictement par son user_id', async () => {
    const orderProducts = vi.fn().mockResolvedValue({
      data: [{ id: 'p-adm', user_id: 'admin-1', nom: 'Produit Admin', prix_unitaire: 10, quantite_restante: 5, valeur_stock: 50 }],
      error: null,
    });
    const orderMovements = vi.fn().mockResolvedValue({
      data: [{ id: 'm-adm', user_id: 'admin-1', produit_id: 'p-adm', type: 'entree', quantite: 5, prix_unitaire: 10 }],
      error: null,
    });
    const eqProducts = vi.fn().mockReturnValue({ order: orderProducts });
    const eqMovements = vi.fn().mockReturnValue({ order: orderMovements });
    const client = {
      from: (table) => ({
        select: () => ({
          eq: table === 'stock_produits' ? eqProducts : eqMovements,
        }),
      }),
    };

    const res = await fetchSharedAdminStock(client, 'admin-1');
    expect(eqProducts).toHaveBeenCalledWith('user_id', 'admin-1');
    expect(eqMovements).toHaveBeenCalledWith('user_id', 'admin-1');
    expect(res.products).toHaveLength(1);
    expect(res.products[0].nom).toBe('Produit Admin');
  });

  it('affiche la section Utilisateurs avec Retirer l’accès, protection des admins et partage de stock', () => {
    const root = document.getElementById('root');
    const onDecide = vi.fn();
    const onChangeShareLevel = vi.fn();

    renderAdminView(
      root,
      {
        isAdmin: true,
        user: { id: 'admin-1', email: 'informatiquedaniele@gmail.com' },
        pendingAccessRequests: [],
        allUsers: [
          {
            user_id: 'admin-1',
            email: 'informatiquedaniele@gmail.com',
            role: 'administrateur',
            statut: 'accepte',
            date_inscription: '2026-12-01T10:00:00Z',
            niveau_acces_stock: 'aucun',
          },
          {
            user_id: 'admin-2',
            email: 'bambalineservice2020@gmail.com',
            role: 'administrateur',
            statut: 'accepte',
            date_inscription: '2026-12-01T10:00:00Z',
            niveau_acces_stock: 'aucun',
          },
          {
            user_id: 'u-accepte',
            email: 'employe@exemple.fr',
            role: 'utilisateur',
            statut: 'accepte',
            date_inscription: '2026-12-10T10:00:00Z',
            niveau_acces_stock: 'lecture_seule',
          },
          {
            user_id: 'u-refuse',
            email: 'ancien@exemple.fr',
            role: 'utilisateur',
            statut: 'refuse',
            date_inscription: '2026-12-05T10:00:00Z',
            niveau_acces_stock: 'aucun',
          },
        ],
      },
      { onDecide, onChangeShareLevel }
    );

    expect(root.textContent).toContain('Utilisateurs');
    expect(root.querySelector('[data-revoke-user="admin-1"]')).toBeNull();
    expect(root.querySelector('[data-revoke-user="admin-2"]')).toBeNull();

    const revokeBtn = root.querySelector('[data-revoke-user="u-accepte"]');
    expect(revokeBtn.textContent.trim()).toBe("Retirer l'accès");
    revokeBtn.click();
    expect(onDecide).toHaveBeenCalledWith('u-accepte', 'refuse');

    const reacceptBtn = root.querySelector('[data-accept-user="u-refuse"]');
    expect(reacceptBtn.textContent.trim()).toBe('Accepter');

    const shareSelect = root.querySelector('[data-share-select="u-accepte"]');
    expect(shareSelect.value).toBe('lecture_seule');
    shareSelect.value = 'lecture_modification';
    shareSelect.dispatchEvent(new Event('change'));
    expect(onChangeShareLevel).toHaveBeenCalledWith('u-accepte', 'lecture_modification');
  });

  it('cache les boutons d’édition en lecture seule et les affiche en lecture et modification sur le stock de l’administrateur', () => {
    const root = document.getElementById('root');
    const sharedProducts = [
      {
        id: 'p1',
        user_id: 'admin-1',
        nom: 'Carton A4',
        categorie: 'Fournitures',
        quantite_restante: 10,
        unite: 'boîte',
        prix_unitaire: 20,
        valeur_stock: 200,
        seuil_alerte: 2,
      },
    ];

    renderAdminStockView(
      root,
      {
        currency: 'EUR',
        selectedSharedAdminId: 'admin-1',
        sharedStocks: [
          { admin_id: 'admin-1', admin_email: 'informatiquedaniele@gmail.com', niveau: 'lecture_seule' },
        ],
        adminStockProducts: sharedProducts,
        adminStockMovements: [
          {
            id: 'm1',
            produit_id: 'p1',
            type: 'entree',
            quantite: 10,
            prix_unitaire: 20,
            date_mouvement: '2026-12-23T10:00:00Z',
            note: 'Livraison',
          },
        ],
        adminStockFilters: { search: '', category: 'all', onlyAlerts: false },
      },
      {}
    );

    expect(root.textContent).toContain("Stock de l'administrateur");
    expect(root.textContent).toContain('Lecture seule');
    expect(root.textContent).toContain('Carton A4');
    expect(root.textContent).toContain('Livraison');
    expect(root.querySelector('[data-open-product-modal]')).toBeNull();
    expect(root.querySelector('[data-open-movement-modal]')).toBeNull();
    expect(root.querySelector('[data-edit-product]')).toBeNull();
    expect(root.querySelector('[data-delete-product]')).toBeNull();
    expect(root.querySelector('[data-delete-shared-movement]')).toBeNull();

    renderAdminStockView(
      root,
      {
        currency: 'EUR',
        selectedSharedAdminId: 'admin-1',
        sharedStocks: [
          { admin_id: 'admin-1', admin_email: 'informatiquedaniele@gmail.com', niveau: 'lecture_modification' },
        ],
        adminStockProducts: sharedProducts,
        adminStockMovements: [
          {
            id: 'm1',
            produit_id: 'p1',
            type: 'entree',
            quantite: 10,
            prix_unitaire: 20,
            date_mouvement: '2026-12-23T10:00:00Z',
            note: 'Livraison',
          },
        ],
        adminStockFilters: { search: '', category: 'all', onlyAlerts: false },
      },
      {
        onOpenProductModal: vi.fn(),
        onOpenMovementModal: vi.fn(),
        onDeleteProduct: vi.fn(),
        onDeleteMovement: vi.fn(),
      }
    );

    expect(root.textContent).toContain('Lecture et modification');
    expect(root.querySelector('[data-open-product-modal]')).not.toBeNull();
    expect(root.querySelector('[data-open-movement-modal]')).not.toBeNull();
    expect(root.querySelector('[data-edit-product="p1"]')).not.toBeNull();
    expect(root.querySelector('[data-delete-product="p1"]')).not.toBeNull();
    expect(root.querySelector('[data-delete-shared-movement="m1"]')).not.toBeNull();
  });

  it('affiche le message d’attente et vérifie la séparation des stocks dans main.js', () => {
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

    const mainJs = fs.readFileSync(path.resolve(process.cwd(), 'src', 'main.js'), 'utf-8');
    expect(mainJs).toContain('stockRows.filter((p) => p.user_id === state.user.id)');
    expect(mainJs).toContain("Stock de l'administrateur");
    expect(mainJs).toContain("table: 'acces_stock_partage'");
  });
});
