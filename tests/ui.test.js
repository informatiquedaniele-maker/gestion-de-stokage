import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderAuthScreen } from '../src/ui/authView.js';
import { renderStockView } from '../src/ui/stockView.js';
import { renderHistoryView } from '../src/ui/historyView.js';
import { renderSettingsView } from '../src/ui/settingsView.js';
import { flushSyncQueue } from '../src/services/sync.js';
import { enqueueOperation } from '../src/lib/offline.js';
import { isSupabaseConfigured } from '../src/lib/supabase.js';

describe('Étape 8 — Interface, Paramètres et Synchronisation', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '<div id="root"></div>';
  });

  it('vérifie la lecture sécurisée des variables d’environnement Supabase', () => {
    expect(isSupabaseConfigured({})).toBe(false);
    expect(
      isSupabaseConfigured({
        VITE_SUPABASE_URL: 'https://votre-projet.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'votre-cle',
      })
    ).toBe(false);
    expect(
      isSupabaseConfigured({
        VITE_SUPABASE_URL: 'https://abcxyz.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',
      })
    ).toBe(true);
  });

  it('affiche l’écran de connexion / inscription et le message si non configuré', () => {
    const root = document.getElementById('root');
    renderAuthScreen(root, { configured: false, handlers: {} });
    expect(root.textContent).toContain('Configuration Supabase requise');

    renderAuthScreen(root, {
      configured: true,
      mode: 'login',
      handlers: { onModeChange: vi.fn(), onSubmitMain: vi.fn() },
    });
    expect(root.querySelector('#auth-email')).not.toBeNull();
    expect(root.querySelector('#auth-password')).not.toBeNull();
  });

  it('met en rouge les lignes dont le stock est sous le seuil d’alerte', () => {
    const root = document.getElementById('root');
    const state = {
      currency: 'EUR',
      stockFilters: { search: '', category: 'all', onlyAlerts: false },
      products: [
        {
          id: 'p1',
          nom: 'Toner Noir',
          categorie: 'Fournitures',
          quantite_restante: 1,
          unite: 'pièce',
          prix_unitaire: 45,
          valeur_stock: 45,
          seuil_alerte: 3,
        },
        {
          id: 'p2',
          nom: 'Papier A4',
          categorie: 'Fournitures',
          quantite_restante: 20,
          unite: 'boîte',
          prix_unitaire: 15,
          valeur_stock: 300,
          seuil_alerte: 5,
        },
      ],
    };

    renderStockView(root, state, {
      onOpenProductModal: vi.fn(),
      onOpenMovementModal: vi.fn(),
      onDeleteProduct: vi.fn(),
    });

    const rows = root.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows[0].classList.contains('row-alert')).toBe(true);
    expect(rows[1].classList.contains('row-alert')).toBe(false);
  });

  it('affiche l’historique et les paramètres', () => {
    const root = document.getElementById('root');
    const state = {
      user: { id: 'u1', email: 'client@exemple.fr' },
      currency: 'EUR',
      pendingCount: 0,
      canInstall: true,
      isOnline: true,
      products: [{ id: 'p1', nom: 'Toner Noir', unite: 'pièce' }],
      movements: [
        {
          id: 'm1',
          produit_id: 'p1',
          type: 'entree',
          quantite: 4,
          prix_unitaire: 45,
          date_mouvement: '2026-12-08T10:00:00Z',
          note: 'Réassort',
        },
      ],
      historyFilters: { produitId: '', type: 'all', startDate: '', endDate: '' },
    };

    renderHistoryView(root, state, {
      onFilterChange: vi.fn(),
      onOpenMovementModal: vi.fn(),
      onDeleteMovement: vi.fn(),
    });
    expect(root.textContent).toContain('Toner Noir');
    expect(root.textContent).toContain('Réassort');

    renderSettingsView(root, state, {
      onChangeCurrency: vi.fn(),
      onExportCsv: vi.fn(),
      onExportJson: vi.fn(),
      onImportFile: vi.fn(),
      onManualSync: vi.fn(),
      onInstallApp: vi.fn(),
      onLogout: vi.fn(),
      onNotify: vi.fn(),
    });
    expect(root.querySelector('#settings-currency')).not.toBeNull();
    expect(root.querySelector('#settings-install-btn')).not.toBeNull();
    expect(root.querySelector('#logout-btn')).not.toBeNull();
  });

  it('resynchronise la file d’attente hors ligne au retour de la connexion', async () => {
    enqueueOperation('u1', {
      entity: 'produits',
      action: 'insert',
      payload: { id: 'p1', user_id: 'u1', nom: 'Test' },
    });

    const upsert = vi.fn().mockResolvedValue({ error: null });
    const mockClient = {
      from: () => ({ upsert }),
    };

    const res = await flushSyncQueue(mockClient, 'u1');
    expect(res.synced).toBe(1);
    expect(res.remaining).toBe(0);
    expect(upsert).toHaveBeenCalledTimes(1);
  });

  it('applique les règles CSS d’adaptation mobile (téléphone)', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src', 'styles', 'main.css'), 'utf-8');

    expect(css).toContain('overflow-x: clip');
    expect(css).toContain('minmax(min(100%, 300px), 1fr)');
    expect(css).toContain('.mobile-bottom-nav');
    expect(css).toContain('env(safe-area-inset-bottom, 0px)');
    expect(css).toContain('dialog[open]');
    expect(css).toContain('@container (width < 680px)');
    expect(css).toContain('.topbar-search input#global-search-input');
    expect(css).toContain('position: static;');

    const mainJs = fs.readFileSync(path.resolve(process.cwd(), 'src', 'main.js'), 'utf-8');
    expect(mainJs).not.toContain('id="topbar-install-btn"');
    expect(mainJs).toContain('id="topbar-currency-select"');

    const sw = fs.readFileSync(path.resolve(process.cwd(), 'public', 'sw.js'), 'utf-8');
    expect(sw).toContain('stockflow-shell-v3');
  });

  it('prend en charge plusieurs devises (EUR, USD, GBP, XOF, personnalisée)', async () => {
    const { CURRENCIES, formatCurrency, getCurrencySymbol, normalizeCurrencyCode } = await import(
      '../src/lib/format.js'
    );

    const codes = CURRENCIES.map((c) => c.code);
    expect(codes).toContain('EUR');
    expect(codes).toContain('USD');
    expect(codes).toContain('GBP');
    expect(codes).toContain('CHF');
    expect(codes).toContain('XOF');
    expect(codes).toContain('MAD');

    expect(formatCurrency(100, 'EUR')).toContain('€');
    expect(formatCurrency(100, 'USD')).toContain('$');
    expect(formatCurrency(1000, 'XOF')).toContain('1');
    expect(normalizeCurrencyCode(' aed ')).toBe('AED');
    expect(getCurrencySymbol('USD')).toBe('$');
  });
});
