import './styles/main.css';
import { getSupabaseClient, isSupabaseConfigured } from './lib/supabase.js';
import { CURRENCIES, escapeHtml, getCurrencySymbol, normalizeCurrencyCode } from './lib/format.js';
import {
  loadCachedData,
  saveCachedData,
  loadPrefs,
  savePrefs,
  loadSyncQueue,
  isOfflineError,
} from './lib/offline.js';
import {
  getSession,
  signInWithEmail,
  signUpWithEmail,
  sendPasswordReset,
  updatePassword,
  updateUserPreferences,
  signOutUser,
} from './services/auth.js';
import {
  computeStockProducts,
  fetchStockProducts,
  createProduct,
  updateProduct,
  deleteProduct,
  isLowStock,
} from './services/products.js';
import { fetchMovements, createMovement, deleteMovement } from './services/movements.js';
import {
  flushSyncQueue,
  exportStockToCsv,
  exportStockToJson,
  importStockData,
} from './services/sync.js';
import { ICONS } from './ui/icons.js';
import {
  fetchMyAccess,
  fetchPendingAccessRequests,
  fetchAllUsersAdmin,
  decideAccessRequest,
  setSharedStockAccess,
  fetchMySharedStocks,
  fetchSharedAdminStock,
} from './services/access.js';
import { renderAuthScreen } from './ui/authView.js';
import { renderDashboardView } from './ui/dashboardView.js';
import { renderStockView } from './ui/stockView.js';
import { renderHistoryView } from './ui/historyView.js';
import { renderAdminView, renderAccessBlockedScreen } from './ui/adminView.js';
import { renderAdminStockView } from './ui/adminStockView.js';
import { renderSettingsView } from './ui/settingsView.js';
import { renderModalsMarkup, initModals } from './ui/modals.js';
import { destroyDashboardCharts } from './ui/charts.js';
import { initPwa, canOfferInstall, isStandaloneMode, triggerInstallPrompt } from './pwa.js';

const rootEl = document.getElementById('app');
const supabase = getSupabaseClient();

const state = {
  user: null,
  accessStatus: null, // 'en_attente' | 'accepte' | 'refuse' | null
  isAdmin: false,
  pendingAccessRequests: [],
  allUsers: [],
  adminError: null,
  sharedStocks: [],
  selectedSharedAdminId: null,
  adminStockProducts: [],
  adminStockMovements: [],
  adminStockFilters: { search: '', category: 'all', onlyAlerts: false },
  modalTargetOwnerId: null,
  authMode: 'login', // 'login' | 'signup' | 'reset' | 'recovery'
  authError: null,
  authMessage: null,
  route: 'dashboard', // 'dashboard' | 'stock' | 'admin-stock' | 'history' | 'admin' | 'settings'
  period: 'month', // 'month' | '3months' | 'year'
  currency: 'EUR',
  products: [],
  movements: [],
  stockFilters: { search: '', category: 'all', onlyAlerts: false },
  historyFilters: { produitId: '', type: 'all', startDate: '', endDate: '' },
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  isSyncing: false,
  pendingCount: 0,
  canInstall: canOfferInstall(),
  isInstalled: isStandaloneMode(),
};

let modalsApi = null;
let realtimeChannel = null;
let realtimeChannelSeq = 0;
let subscribedSharedAdminId = null;

function getActiveSharedStock() {
  if (!state.sharedStocks.length) return null;
  return (
    state.sharedStocks.find((s) => s.admin_id === state.selectedSharedAdminId) ||
    state.sharedStocks[0]
  );
}

function showToast(message, variant = 'info') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }
  const toast = document.createElement('div');
  toast.className = `toast ${variant}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 4200);
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function syncAndRefresh({ silent = false } = {}) {
  if (!supabase || !state.user) return;
  state.pendingCount = loadSyncQueue(state.user.id).length;

  if (!state.isOnline) {
    renderShellAndView();
    return;
  }

  state.isSyncing = true;
  renderStatusBanner();

  try {
    const flushResult = await flushSyncQueue(supabase, state.user.id);
    if (flushResult.synced > 0 && !silent) {
      showToast(`${flushResult.synced} modification(s) hors ligne synchronisée(s).`, 'success');
    }

    const [stockRows, movRows] = await Promise.all([
      fetchStockProducts(supabase),
      fetchMovements(supabase),
    ]);

    const ownStockRows = stockRows.filter((p) => p.user_id === state.user.id);
    const ownMovRows = movRows.filter((m) => m.user_id === state.user.id);

    state.products = ownStockRows;
    state.movements = ownMovRows;
    state.pendingCount = loadSyncQueue(state.user.id).length;

    saveCachedData(state.user.id, {
      products: ownStockRows,
      movements: ownMovRows,
    });
  } catch (err) {
    if (isOfflineError(err)) {
      state.isOnline = false;
    } else if (!silent) {
      showToast(err.message || 'Erreur lors de la synchronisation.', 'error');
    }
  } finally {
    state.isSyncing = false;
    renderShellAndView();
  }
}

function subscribeRealtime() {
  if (!supabase || !state.user) return;
  if (realtimeChannel) {
    const oldChannel = realtimeChannel;
    realtimeChannel = null;
    supabase.removeChannel(oldChannel);
  }

  const activeShare = getActiveSharedStock();
  subscribedSharedAdminId = activeShare?.admin_id || null;
  realtimeChannelSeq += 1;

  const channel = supabase.channel(`stock-sync-${state.user.id}-${realtimeChannelSeq}`);

  if (state.accessStatus === 'accepte' || state.isAdmin) {
    channel
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'produits', filter: `user_id=eq.${state.user.id}` },
        () => syncAndRefresh({ silent: true })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mouvements', filter: `user_id=eq.${state.user.id}` },
        () => syncAndRefresh({ silent: true })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'acces_stock_partage', filter: `user_id=eq.${state.user.id}` },
        () => refreshSharedStocks({ notifyIfRemoved: true })
      );

    if (subscribedSharedAdminId && subscribedSharedAdminId !== state.user.id) {
      channel
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'produits', filter: `user_id=eq.${subscribedSharedAdminId}` },
          () => refreshActiveSharedStockData()
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'mouvements', filter: `user_id=eq.${subscribedSharedAdminId}` },
          () => refreshActiveSharedStockData()
        );
    }
  }

  if (state.isAdmin) {
    channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'demandes_acces' },
      () => refreshAdminRequests()
    );
  } else {
    channel.on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'demandes_acces', filter: `user_id=eq.${state.user.id}` },
      () => handleSignedIn(state.user)
    );
  }

  realtimeChannel = channel.subscribe();
}

async function refreshActiveSharedStockData() {
  const activeShare = getActiveSharedStock();
  if (!supabase || !state.user || !activeShare) {
    state.adminStockProducts = [];
    state.adminStockMovements = [];
    if (state.route === 'admin-stock') renderActiveView();
    return;
  }

  try {
    const res = await fetchSharedAdminStock(supabase, activeShare.admin_id);
    state.adminStockProducts = res.products;
    state.adminStockMovements = res.movements;
  } catch (err) {
    if (!isOfflineError(err)) {
      showToast(err.message || "Impossible de charger le stock de l'administrateur.", 'error');
    }
  }
  if (state.route === 'admin-stock') {
    renderActiveView();
  }
}

async function refreshSharedStocks({ notifyIfRemoved = false } = {}) {
  if (!supabase || !state.user || (state.accessStatus !== 'accepte' && !state.isAdmin)) {
    state.sharedStocks = [];
    state.adminStockProducts = [];
    state.adminStockMovements = [];
    return;
  }

  const hadAccessBefore = state.sharedStocks.length > 0;
  try {
    const shares = await fetchMySharedStocks(supabase, state.user.id);
    state.sharedStocks = shares;

    if (!shares.some((s) => s.admin_id === state.selectedSharedAdminId)) {
      state.selectedSharedAdminId = shares[0]?.admin_id || null;
    }

    const activeShare = getActiveSharedStock();
    if (!activeShare) {
      state.adminStockProducts = [];
      state.adminStockMovements = [];
      if (state.route === 'admin-stock') {
        state.route = 'dashboard';
      }
      if (hadAccessBefore && notifyIfRemoved) {
        showToast("L'administrateur a retiré l'accès à son stock.", 'info');
      }
    } else {
      await refreshActiveSharedStockData();
    }

    if ((activeShare?.admin_id || null) !== subscribedSharedAdminId) {
      subscribeRealtime();
    }
  } catch (err) {
    console.warn('Vérification des accès partagés impossible :', err);
  }

  renderShellAndView();
}

async function refreshAdminRequests() {
  if (!supabase || !state.isAdmin) return;
  state.adminError = null;
  const [pendingRes, allUsersRes] = await Promise.allSettled([
    fetchPendingAccessRequests(supabase),
    fetchAllUsersAdmin(supabase),
  ]);

  if (pendingRes.status === 'fulfilled') {
    state.pendingAccessRequests = pendingRes.value;
  }
  if (allUsersRes.status === 'fulfilled') {
    state.allUsers = allUsersRes.value;
  } else if (pendingRes.status === 'fulfilled') {
    state.allUsers = pendingRes.value;
  }

  const firstErr =
    (allUsersRes.status === 'rejected' && allUsersRes.reason) ||
    (pendingRes.status === 'rejected' && pendingRes.reason) ||
    null;
  if (firstErr) {
    state.adminError = firstErr.message || String(firstErr);
  }

  if (state.route === 'admin') {
    renderActiveView();
  }
}

function applyOptimisticCache() {
  if (!state.user) return;
  state.products = computeStockProducts(state.products, state.movements);
  state.pendingCount = loadSyncQueue(state.user.id).length;
  saveCachedData(state.user.id, {
    products: state.products,
    movements: state.movements,
  });
}

function renderStatusBanner() {
  const bannerSlot = document.getElementById('status-banner-slot');
  if (!bannerSlot) return;

  if (!state.isOnline) {
    bannerSlot.innerHTML = `
      <div class="status-banner offline" role="status">
        <span>
          <strong>Vous êtes hors ligne.</strong> Les données en cache sont affichées${
            state.pendingCount > 0
              ? ` (${state.pendingCount} modification(s) en attente de synchronisation).`
              : '. Vos modifications seront synchronisées dès le retour de la connexion.'
          }
        </span>
      </div>
    `;
    return;
  }

  if (state.isSyncing) {
    bannerSlot.innerHTML = `
      <div class="status-banner syncing" role="status">
        <span>Synchronisation avec Supabase en cours...</span>
      </div>
    `;
    return;
  }

  if (state.pendingCount > 0) {
    bannerSlot.innerHTML = `
      <div class="status-banner offline" role="status">
        <span>${state.pendingCount} modification(s) en attente de synchronisation.</span>
        <button type="button" class="btn btn-primary btn-sm" id="banner-sync-btn">Synchroniser</button>
      </div>
    `;
    bannerSlot.querySelector('#banner-sync-btn')?.addEventListener('click', () => syncAndRefresh());
    return;
  }

  bannerSlot.innerHTML = '';
}

function renderActiveView() {
  const viewContainer = document.getElementById('view-container');
  if (!viewContainer) return;

  destroyDashboardCharts();

  const commonHandlers = {
    onNavigate: (route) => {
      state.route = route;
      renderShellAndView();
    },
    onOpenProductModal: (productId) => {
      state.modalTargetOwnerId = state.user.id;
      const product = productId ? state.products.find((p) => p.id === productId) : null;
      modalsApi?.openProductModal(product);
    },
    onOpenMovementModal: (opts) => {
      state.modalTargetOwnerId = state.user.id;
      const opened = modalsApi?.openMovementModal(opts);
      if (opened === false) {
        showToast("Ajoutez d'abord un produit avant d'enregistrer un mouvement.", 'info');
      }
    },
  };

  if (state.route === 'dashboard') {
    renderDashboardView(viewContainer, state, {
      ...commonHandlers,
      onChangePeriod: (period) => {
        state.period = period;
        renderActiveView();
      },
    });
  } else if (state.route === 'stock') {
    renderStockView(viewContainer, state, {
      ...commonHandlers,
      onDeleteProduct: async (productId) => {
        const prod = state.products.find((p) => p.id === productId);
        if (!prod) return;
        const ok = await modalsApi.openConfirmDialog(
          `Supprimer définitivement « ${prod.nom} » ainsi que tout son historique de mouvements ?`
        );
        if (!ok) return;
        try {
          const res = await deleteProduct(supabase, state.user.id, productId);
          state.products = state.products.filter((p) => p.id !== productId);
          state.movements = state.movements.filter((m) => m.produit_id !== productId);
          applyOptimisticCache();
          renderShellAndView();
          showToast(
            res.queued ? 'Suppression enregistrée hors ligne.' : 'Produit supprimé.',
            'success'
          );
        } catch (err) {
          showToast(err.message, 'error');
        }
      },
    });
  } else if (state.route === 'history') {
    renderHistoryView(viewContainer, state, {
      ...commonHandlers,
      onFilterChange: (patch) => {
        state.historyFilters = { ...state.historyFilters, ...patch };
        renderActiveView();
      },
      onDeleteMovement: async (movementId) => {
        const ok = await modalsApi.openConfirmDialog(
          'Supprimer ce mouvement ? La quantité restante du produit sera recalculée.'
        );
        if (!ok) return;
        try {
          const res = await deleteMovement(supabase, state.user.id, movementId);
          state.movements = state.movements.filter((m) => m.id !== movementId);
          applyOptimisticCache();
          renderShellAndView();
          showToast(
            res.queued ? 'Suppression mise en file d’attente.' : 'Mouvement supprimé.',
            'success'
          );
        } catch (err) {
          showToast(err.message, 'error');
        }
      },
    });
  } else if (state.route === 'admin-stock') {
    const activeShare = getActiveSharedStock();
    renderAdminStockView(viewContainer, state, {
      onSelectAdmin: async (adminId) => {
        state.selectedSharedAdminId = adminId;
        subscribeRealtime();
        await refreshActiveSharedStockData();
      },
      onOpenProductModal: (productId) => {
        if (!activeShare || activeShare.niveau !== 'lecture_modification') return;
        state.modalTargetOwnerId = activeShare.admin_id;
        const product = productId
          ? state.adminStockProducts.find((p) => p.id === productId)
          : null;
        modalsApi?.openProductModal(product);
      },
      onOpenMovementModal: (opts) => {
        if (!activeShare || activeShare.niveau !== 'lecture_modification') return;
        state.modalTargetOwnerId = activeShare.admin_id;
        const opened = modalsApi?.openMovementModal(opts);
        if (opened === false) {
          showToast("Ajoutez d'abord un produit avant d'enregistrer un mouvement.", 'info');
        }
      },
      onDeleteProduct: async (productId) => {
        if (!activeShare || activeShare.niveau !== 'lecture_modification') return;
        const prod = state.adminStockProducts.find((p) => p.id === productId);
        if (!prod) return;
        const ok = await modalsApi.openConfirmDialog(
          `Supprimer définitivement « ${prod.nom} » du stock de l'administrateur ?`
        );
        if (!ok) return;
        try {
          await deleteProduct(supabase, activeShare.admin_id, productId);
          state.adminStockProducts = state.adminStockProducts.filter((p) => p.id !== productId);
          state.adminStockMovements = state.adminStockMovements.filter(
            (m) => m.produit_id !== productId
          );
          renderShellAndView();
          showToast('Produit supprimé.', 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
      },
      onDeleteMovement: async (movementId) => {
        if (!activeShare || activeShare.niveau !== 'lecture_modification') return;
        const ok = await modalsApi.openConfirmDialog(
          "Supprimer ce mouvement du stock de l'administrateur ?"
        );
        if (!ok) return;
        try {
          await deleteMovement(supabase, activeShare.admin_id, movementId);
          await refreshActiveSharedStockData();
          renderShellAndView();
          showToast('Mouvement supprimé.', 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
      },
    });
  } else if (state.route === 'admin') {
    renderAdminView(viewContainer, state, {
      onDecide: async (targetUserId, decision) => {
        state.adminError = null;
        try {
          await decideAccessRequest(supabase, targetUserId, decision);
          await refreshAdminRequests();
          showToast(
            decision === 'accepte' ? 'Utilisateur accepté.' : "Accès retiré à l'utilisateur.",
            'success'
          );
        } catch (err) {
          state.adminError = err.message;
        }
        renderActiveView();
      },
      onChangeShareLevel: async (targetUserId, niveau) => {
        state.adminError = null;
        try {
          await setSharedStockAccess(supabase, targetUserId, niveau);
          await refreshAdminRequests();
          showToast(
            niveau === 'aucun'
              ? "Accès au stock partagé retiré."
              : 'Niveau de partage du stock mis à jour.',
            'success'
          );
        } catch (err) {
          state.adminError = err.message;
        }
        renderActiveView();
      },
    });
  } else if (state.route === 'settings') {
    renderSettingsView(viewContainer, state, {
      onChangeCurrency: (currency) => handleCurrencyChange(currency),
      onExportCsv: () => {
        const csv = exportStockToCsv(state.products);
        downloadFile(`stock-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8');
        showToast('Export CSV téléchargé.', 'success');
      },
      onExportJson: () => {
        const json = exportStockToJson(state.products, state.movements, state.currency);
        downloadFile(`sauvegarde-stock-${new Date().toISOString().slice(0, 10)}.json`, json, 'application/json');
        showToast('Sauvegarde JSON téléchargée.', 'success');
      },
      onImportFile: async (file) => {
        try {
          const text = await file.text();
          const res = await importStockData(supabase, state.user.id, file.name, text);
          await syncAndRefresh({ silent: true });
          showToast(
            `Import réussi : ${res.importedProducts} produit(s) et ${res.importedMovements} mouvement(s).`,
            'success'
          );
        } catch (err) {
          showToast(err.message || 'Erreur lors de l’import.', 'error');
        }
      },
      onManualSync: () => syncAndRefresh(),
      onInstallApp: () => triggerInstallPrompt(modalsApi?.iosDialog),
      onLogout: async () => {
        await signOutUser(supabase);
      },
      onNotify: (msg, variant) => showToast(msg, variant),
    });
  }
}

function renderShellAndView() {
  if (!state.user || state.authMode === 'recovery') {
    destroyDashboardCharts();
    modalsApi = null;
    renderAuthScreen(rootEl, {
      mode: state.authMode,
      error: state.authError,
      message: state.authMessage,
      configured: isSupabaseConfigured(),
      handlers: {
        onModeChange: (mode) => {
          state.authMode = mode;
          state.authError = null;
          state.authMessage = null;
          renderShellAndView();
        },
        onSubmitMain: async ({ mode, email, password, fullName }) => {
          state.authError = null;
          state.authMessage = null;
          try {
            if (mode === 'signup') {
              const res = await signUpWithEmail(supabase, { email, password, fullName });
              if (res.needsEmailConfirmation) {
                state.authMessage =
                  'Compte créé ! Vérifiez votre boîte mail pour confirmer votre adresse avant de vous connecter.';
                state.authMode = 'login';
              }
            } else {
              await signInWithEmail(supabase, { email, password });
            }
          } catch (err) {
            state.authError = err.message;
          }
          renderShellAndView();
        },
        onSubmitReset: async (email) => {
          state.authError = null;
          state.authMessage = null;
          try {
            await sendPasswordReset(supabase, email, window.location.origin);
            state.authMessage =
              'Un email de réinitialisation vient de vous être envoyé (pensez à vérifier vos spams).';
          } catch (err) {
            state.authError = err.message;
          }
          renderShellAndView();
        },
        onSubmitRecovery: async (newPassword) => {
          state.authError = null;
          state.authMessage = null;
          try {
            await updatePassword(supabase, newPassword);
            state.authMode = 'login';
            showToast('Mot de passe mis à jour avec succès.', 'success');
          } catch (err) {
            state.authError = err.message;
          }
          renderShellAndView();
        },
      },
    });
    return;
  }

  if (state.accessStatus !== 'accepte' && !state.isAdmin) {
    destroyDashboardCharts();
    modalsApi = null;
    renderAccessBlockedScreen(rootEl, {
      statut: state.accessStatus || 'en_attente',
      email: state.user.email,
      onRefresh: () => handleSignedIn(state.user),
      onLogout: () => signOutUser(supabase),
    });
    return;
  }

  const alertCount = state.products.filter((p) => isLowStock(p)).length;
  const displayName =
    state.user.user_metadata?.full_name || state.user.email?.split('@')[0] || 'Mon espace';
  const initials = displayName.slice(0, 2).toUpperCase();

  if (!document.getElementById('app-shell-root')) {
    rootEl.innerHTML = `
      <div id="app-shell-root" class="app-shell">
        <aside class="sidebar" aria-label="Menu principal">
          <div>
            <div class="brand">
              ${ICONS.logo}
              <span>StockFlow</span>
              <span class="brand-badge">Sync</span>
            </div>
            <nav aria-label="Navigation principale">
              <ul class="nav-list">
                <li>
                  <button type="button" class="nav-btn" data-route="dashboard">
                    ${ICONS.dashboard}
                    <span>Tableau de bord</span>
                  </button>
                </li>
                <li>
                  <button type="button" class="nav-btn" data-route="stock">
                    ${ICONS.stock}
                    <span>Liste du stock</span>
                  </button>
                </li>
                <li id="nav-admin-stock-item" hidden>
                  <button type="button" class="nav-btn" data-route="admin-stock">
                    ${ICONS.stock}
                    <span>Stock de l'administrateur</span>
                  </button>
                </li>
                <li>
                  <button type="button" class="nav-btn" data-route="history">
                    ${ICONS.history}
                    <span>Historique</span>
                  </button>
                </li>
                <li id="nav-admin-item" hidden>
                  <button type="button" class="nav-btn" data-route="admin">
                    ${ICONS.admin}
                    <span>Administration</span>
                  </button>
                </li>
                <li>
                  <button type="button" class="nav-btn" data-route="settings">
                    ${ICONS.settings}
                    <span>Paramètres</span>
                  </button>
                </li>
              </ul>
            </nav>
          </div>

          <div style="display:flex;flex-direction:column;gap:0.75rem;">
            <div class="sidebar-card" id="sidebar-install-card" hidden>
              <strong>Application mobile & bureau</strong>
              <p>Installez StockFlow pour accéder à votre stock en 1 clic, même hors ligne.</p>
              <button type="button" class="btn btn-accent btn-sm" id="sidebar-install-btn">
                Installer l'application
              </button>
            </div>

            <button type="button" class="nav-btn" id="sidebar-logout-btn">
              ${ICONS.logout}
              <span>Déconnexion</span>
            </button>
          </div>
        </aside>

        <div class="main-column">
          <header class="topbar">
            <div class="mobile-brand">
              ${ICONS.logo}
              <span>StockFlow</span>
            </div>

            <div class="topbar-search">
              ${ICONS.search}
              <input id="global-search-input" type="search" placeholder="Rechercher un produit..." aria-label="Rechercher un produit dans le stock" />
            </div>

            <div class="topbar-actions">
              <select id="topbar-currency-select" class="topbar-currency" aria-label="Changer de devise"></select>
              <button type="button" class="alert-pill" id="topbar-alert-btn" aria-label="Voir les produits en alerte">
                ${ICONS.bell}
                <span class="alert-badge" id="topbar-alert-count" hidden>0</span>
              </button>
              <div class="user-chip">
                <div class="user-avatar" id="user-avatar-initials"></div>
                <div class="user-meta">
                  <span id="user-display-name"></span>
                  <small id="user-email-label"></small>
                </div>
              </div>
            </div>
          </header>

          <main class="main-content">
            <div id="status-banner-slot"></div>
            <div id="view-container"></div>
          </main>
        </div>

        <nav class="mobile-bottom-nav" aria-label="Navigation mobile">
          <button type="button" class="mobile-bottom-btn" data-route="dashboard">
            ${ICONS.dashboard}
            <span>Accueil</span>
          </button>
          <button type="button" class="mobile-bottom-btn" data-route="stock">
            ${ICONS.stock}
            <span>Stock</span>
          </button>
          <button type="button" class="mobile-bottom-btn" data-route="admin-stock" id="mobile-nav-admin-stock-btn" hidden>
            ${ICONS.stock}
            <span>Stock admin</span>
          </button>
          <button type="button" class="mobile-bottom-btn" data-route="history">
            ${ICONS.history}
            <span>Historique</span>
          </button>
          <button type="button" class="mobile-bottom-btn" data-route="admin" id="mobile-nav-admin-btn" hidden>
            ${ICONS.admin}
            <span>Administration</span>
          </button>
          <button type="button" class="mobile-bottom-btn" data-route="settings">
            ${ICONS.settings}
            <span>Paramètres</span>
          </button>
        </nav>

        ${renderModalsMarkup()}
      </div>
    `;

    modalsApi = initModals(rootEl, {
      getProducts: () =>
        state.modalTargetOwnerId && state.modalTargetOwnerId !== state.user.id
          ? state.adminStockProducts
          : state.products,
      getCurrency: () => state.currency,
      onSaveProduct: async (payload) => {
        const targetOwnerId = state.modalTargetOwnerId || state.user.id;
        const isShared = targetOwnerId !== state.user.id;

        if (isShared && !state.isOnline) {
          throw new Error('Connexion internet requise pour modifier le stock partagé.');
        }

        if (payload.id) {
          const res = await updateProduct(supabase, targetOwnerId, payload.id, payload);
          if (isShared) {
            state.adminStockProducts = state.adminStockProducts.map((p) =>
              p.id === payload.id
                ? computeStockProducts([{ ...p, ...res.record }], state.adminStockMovements.filter((m) => m.produit_id === payload.id))[0]
                : p
            );
            renderShellAndView();
            showToast('Produit modifié.', 'success');
            return;
          }
          state.products = state.products.map((p) =>
            p.id === payload.id ? { ...p, ...res.record } : p
          );
          applyOptimisticCache();
          renderShellAndView();
          showToast(
            res.queued ? 'Modification enregistrée hors ligne.' : 'Produit modifié.',
            'success'
          );
        } else {
          const res = await createProduct(supabase, targetOwnerId, payload);
          if (isShared) {
            const added = computeStockProducts([res.record], [])[0];
            state.adminStockProducts = [added, ...state.adminStockProducts];
            renderShellAndView();
            showToast('Produit ajouté au stock partagé.', 'success');
            return;
          }
          state.products = [res.record, ...state.products];
          applyOptimisticCache();
          renderShellAndView();
          showToast(
            res.queued ? 'Produit ajouté hors ligne.' : 'Produit ajouté au stock.',
            'success'
          );
        }
      },
      onSaveMovement: async (payload, availableStock) => {
        const targetOwnerId = state.modalTargetOwnerId || state.user.id;
        const isShared = targetOwnerId !== state.user.id;

        if (isShared && !state.isOnline) {
          throw new Error('Connexion internet requise pour modifier le stock partagé.');
        }

        const res = await createMovement(supabase, targetOwnerId, payload, availableStock);
        const list = isShared ? state.adminStockProducts : state.products;
        const prod = list.find((p) => p.id === payload.produit_id);
        const enriched = {
          ...res.record,
          produits: res.record.produits || (prod ? { nom: prod.nom, unite: prod.unite, categorie: prod.categorie } : null),
        };

        if (isShared) {
          state.adminStockMovements = [enriched, ...state.adminStockMovements];
          await refreshActiveSharedStockData();
          renderShellAndView();
          showToast('Mouvement enregistré.', 'success');
          return;
        }

        state.movements = [enriched, ...state.movements];
        applyOptimisticCache();
        renderShellAndView();
        showToast(
          res.queued ? 'Mouvement enregistré hors ligne.' : 'Mouvement enregistré.',
          'success'
        );
      },
    });

    rootEl.querySelectorAll('[data-route]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextRoute = btn.getAttribute('data-route');
        if (nextRoute === 'admin' && !state.isAdmin) return;
        if (nextRoute === 'admin-stock' && state.sharedStocks.length === 0) return;
        state.route = nextRoute;
        if (nextRoute === 'admin') {
          refreshAdminRequests();
        } else if (nextRoute === 'admin-stock') {
          refreshActiveSharedStockData();
        }
        renderShellAndView();
      });
    });

    rootEl.querySelector('#global-search-input')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        state.stockFilters.search = e.target.value;
        state.route = 'stock';
        renderShellAndView();
      }
    });

    rootEl.querySelector('#topbar-alert-btn')?.addEventListener('click', () => {
      state.stockFilters.onlyAlerts = true;
      state.route = 'stock';
      renderShellAndView();
    });

    rootEl.querySelector('#topbar-currency-select')?.addEventListener('change', (e) => {
      if (e.target.value === 'CUSTOM') {
        state.route = 'settings';
        renderShellAndView();
        setTimeout(() => document.getElementById('settings-custom-currency')?.focus(), 0);
        return;
      }
      handleCurrencyChange(e.target.value);
    });

    rootEl.querySelector('#sidebar-install-btn')?.addEventListener('click', () => {
      triggerInstallPrompt(modalsApi?.iosDialog);
    });

    rootEl.querySelector('#sidebar-logout-btn')?.addEventListener('click', async () => {
      await signOutUser(supabase);
    });
  }

  // Mise à jour des états dynamiques du shell
  rootEl.querySelectorAll('[data-route]').forEach((btn) => {
    const isCurrent = btn.getAttribute('data-route') === state.route;
    if (isCurrent) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  rootEl.querySelector('#user-avatar-initials').textContent = initials;
  rootEl.querySelector('#user-display-name').textContent = displayName;
  rootEl.querySelector('#user-email-label').textContent = state.user.email || '';

  const alertBadge = rootEl.querySelector('#topbar-alert-count');
  alertBadge.textContent = String(alertCount);
  alertBadge.hidden = alertCount === 0;

  const topbarCurrency = rootEl.querySelector('#topbar-currency-select');
  if (topbarCurrency) {
    const isListed = CURRENCIES.some((c) => c.code === state.currency);
    topbarCurrency.innerHTML = [
      ...CURRENCIES.map(
        (c) => `<option value="${c.code}">${c.code} (${escapeHtml(c.symbol)})</option>`
      ),
      ...(isListed
        ? []
        : [
            `<option value="${escapeHtml(state.currency)}">${escapeHtml(state.currency)} (${escapeHtml(
              getCurrencySymbol(state.currency)
            )})</option>`,
          ]),
      '<option value="CUSTOM">Autre...</option>',
    ].join('');
    topbarCurrency.value = state.currency;
  }

  const navAdminItem = rootEl.querySelector('#nav-admin-item');
  const mobileAdminBtn = rootEl.querySelector('#mobile-nav-admin-btn');
  if (navAdminItem) navAdminItem.hidden = !state.isAdmin;
  if (mobileAdminBtn) mobileAdminBtn.hidden = !state.isAdmin;

  const hasSharedAccess = state.sharedStocks.length > 0;
  const navAdminStockItem = rootEl.querySelector('#nav-admin-stock-item');
  const mobileAdminStockBtn = rootEl.querySelector('#mobile-nav-admin-stock-btn');
  if (navAdminStockItem) navAdminStockItem.hidden = !hasSharedAccess;
  if (mobileAdminStockBtn) mobileAdminStockBtn.hidden = !hasSharedAccess;

  const sidebarInstall = rootEl.querySelector('#sidebar-install-card');
  if (sidebarInstall) sidebarInstall.hidden = !state.canInstall;

  renderStatusBanner();
  renderActiveView();
}

async function bootstrap() {
  initPwa({
    onInstallAvailabilityChange: (available) => {
      state.canInstall = available;
      state.isInstalled = isStandaloneMode();
      const sidebarInstall = document.getElementById('sidebar-install-card');
      if (sidebarInstall) sidebarInstall.hidden = !available;
      if (state.route === 'settings') renderActiveView();
    },
    onNetworkChange: (online) => {
      state.isOnline = online;
      renderStatusBanner();
      if (online && state.user) {
        syncAndRefresh();
        refreshSharedStocks();
      }
    },
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && state.user && state.isOnline) {
        refreshSharedStocks();
      }
    });
  }

  if (!supabase) {
    renderShellAndView();
    return;
  }

  try {
    const { user } = await getSession(supabase);
    if (user) {
      await handleSignedIn(user);
    } else {
      renderShellAndView();
    }
  } catch {
    renderShellAndView();
  }

  supabase.auth.onAuthStateChange(async (event, session) => {
    if (event === 'PASSWORD_RECOVERY') {
      state.user = session?.user ?? null;
      state.authMode = 'recovery';
      renderShellAndView();
      return;
    }

    if (event === 'SIGNED_IN' && session?.user) {
      if (state.authMode !== 'recovery') {
        await handleSignedIn(session.user);
      }
    } else if (event === 'SIGNED_OUT') {
      state.user = null;
      state.accessStatus = null;
      state.isAdmin = false;
      state.pendingAccessRequests = [];
      state.allUsers = [];
      state.adminError = null;
      state.sharedStocks = [];
      state.selectedSharedAdminId = null;
      state.adminStockProducts = [];
      state.adminStockMovements = [];
      state.modalTargetOwnerId = null;
      subscribedSharedAdminId = null;
      if (state.route === 'admin' || state.route === 'admin-stock') state.route = 'dashboard';
      state.products = [];
      state.movements = [];
      state.authMode = 'login';
      if (realtimeChannel) {
        supabase.removeChannel(realtimeChannel);
        realtimeChannel = null;
      }
      renderShellAndView();
    }
  });
}

async function handleCurrencyChange(rawCurrency) {
  const currency = normalizeCurrencyCode(rawCurrency);
  state.currency = currency;
  if (state.user) {
    savePrefs(state.user.id, { currency });
    try {
      if (state.isOnline) {
        await updateUserPreferences(supabase, { currency });
      }
      showToast(`Devise changée en ${currency} (${getCurrencySymbol(currency)}).`, 'success');
    } catch {
      showToast(`Devise ${currency} enregistrée localement.`, 'info');
    }
  }
  renderShellAndView();
}

async function handleSignedIn(user) {
  state.user = user;
  state.authError = null;
  state.authMessage = null;

  const prefs = loadPrefs(user.id);
  state.currency = user.user_metadata?.currency || prefs.currency || 'EUR';

  try {
    const access = await fetchMyAccess(supabase, user);
    state.accessStatus = access.statut;
    state.isAdmin = access.isAdmin;
    savePrefs(user.id, {
      ...prefs,
      currency: state.currency,
      accessStatus: access.statut,
      isAdmin: access.isAdmin,
    });
  } catch (err) {
    if (isOfflineError(err) && prefs.accessStatus === 'accepte') {
      state.accessStatus = 'accepte';
      state.isAdmin = Boolean(prefs.isAdmin);
    } else {
      state.accessStatus = 'en_attente';
      state.isAdmin = false;
    }
  }

  if (state.accessStatus !== 'accepte' && !state.isAdmin) {
    state.products = [];
    state.movements = [];
    renderShellAndView();
    subscribeRealtime();
    return;
  }

  // Affichage immédiat du cache hors ligne pendant la synchronisation
  const cached = loadCachedData(user.id);
  state.products = computeStockProducts(cached.products, cached.movements);
  state.movements = cached.movements || [];
  state.pendingCount = loadSyncQueue(user.id).length;

  renderShellAndView();
  subscribeRealtime();
  if (state.isAdmin) {
    refreshAdminRequests();
  }
  await Promise.all([syncAndRefresh({ silent: true }), refreshSharedStocks()]);
}

bootstrap();
