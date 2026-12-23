import { ICONS } from './icons.js';
import { escapeHtml, formatCurrency, formatDateTime, formatNumber } from '../lib/format.js';
import { filterStockProducts } from '../services/dashboard.js';
import { isLowStock } from '../services/products.js';

function renderSharedStockTableMarkup(filtered, totalProductsCount, currency, canEdit) {
  if (filtered.length === 0) {
    return `<div class="empty-state">
      <p>${totalProductsCount === 0 ? "Le stock de l'administrateur est vide." : 'Aucun produit ne correspond à votre recherche.'}</p>
      ${
        canEdit
          ? `<button type="button" class="btn btn-primary" data-open-product-modal>
              ${ICONS.plus}
              <span>Ajouter un produit</span>
            </button>`
          : ''
      }
    </div>`;
  }

  return `<div tabindex="0" role="region" aria-label="Stock de l'administrateur" class="table-wrapper responsive-table">
    <table>
      <thead>
        <tr>
          <th>Produit</th>
          <th>Catégorie</th>
          <th>Quantité restante</th>
          <th>Prix unitaire</th>
          <th>Valeur en stock</th>
          ${canEdit ? '<th>Actions</th>' : ''}
        </tr>
      </thead>
      <tbody>
        ${filtered
          .map((p) => {
            const alert = isLowStock(p);
            return `
              <tr class="${alert ? 'row-alert' : ''}">
                <th>
                  <div>${escapeHtml(p.nom)}</div>
                  ${
                    alert
                      ? `<span class="badge badge-danger stock-alert-badge">
                          ${p.quantite_restante <= 0 ? 'Rupture' : `Sous le seuil (${formatNumber(p.seuil_alerte)})`}
                        </span>`
                      : ''
                  }
                </th>
                <td data-label="Catégorie">
                  <span class="badge badge-neutral">${escapeHtml(p.categorie)}</span>
                </td>
                <td data-label="Quantité restante">
                  <strong>${formatNumber(p.quantite_restante)}</strong> ${escapeHtml(p.unite)}
                </td>
                <td data-label="Prix unitaire">${escapeHtml(formatCurrency(p.prix_unitaire, currency))}</td>
                <td data-label="Valeur en stock"><strong>${escapeHtml(formatCurrency(p.valeur_stock, currency))}</strong></td>
                ${
                  canEdit
                    ? `<td data-label="Actions">
                        <div class="row-actions">
                          <button type="button" class="btn btn-success btn-sm" data-move-entry="${escapeHtml(p.id)}" title="Enregistrer une entrée">
                            + Entrée
                          </button>
                          <button type="button" class="btn btn-secondary btn-sm" data-move-exit="${escapeHtml(p.id)}" title="Enregistrer une sortie" ${p.quantite_restante <= 0 ? 'disabled' : ''}>
                            - Sortie
                          </button>
                          <button type="button" class="btn btn-secondary btn-sm" data-edit-product="${escapeHtml(p.id)}" aria-label="Modifier ${escapeHtml(p.nom)}">
                            ${ICONS.edit}
                          </button>
                          <button type="button" class="btn btn-danger-soft btn-sm" data-delete-product="${escapeHtml(p.id)}" aria-label="Supprimer ${escapeHtml(p.nom)}">
                            ${ICONS.trash}
                          </button>
                        </div>
                      </td>`
                    : ''
                }
              </tr>
            `;
          })
          .join('')}
      </tbody>
    </table>
  </div>`;
}

export function renderAdminStockView(container, state, handlers) {
  const sharedStocks = state.sharedStocks || [];
  const activeShare =
    sharedStocks.find((s) => s.admin_id === state.selectedSharedAdminId) || sharedStocks[0] || null;

  if (!activeShare) {
    container.innerHTML = `
      <section class="card">
        <div class="empty-state">
          <p>Vous n'avez accès au stock d'aucun administrateur.</p>
        </div>
      </section>
    `;
    return;
  }

  const canEdit = activeShare.niveau === 'lecture_modification';
  const products = state.adminStockProducts || [];
  const movements = state.adminStockMovements || [];
  const productMap = new Map(products.map((p) => [p.id, p]));
  const currency = state.currency;
  const filters = state.adminStockFilters || { search: '', category: 'all', onlyAlerts: false };
  const categories = Array.from(new Set(products.map((p) => p.categorie).filter(Boolean))).sort();
  const filtered = filterStockProducts(products, filters);
  const totalFilteredValue = filtered.reduce((s, p) => s + (Number(p.valeur_stock) || 0), 0);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Stock de l'administrateur</h1>
        <p id="admin-stock-summary">
          ${escapeHtml(activeShare.admin_email)} —
          <span class="badge ${canEdit ? 'badge-success' : 'badge-neutral'}">
            ${canEdit ? 'Lecture et modification' : 'Lecture seule'}
          </span>
          — ${filtered.length} produit(s) — Valeur : <strong>${escapeHtml(formatCurrency(totalFilteredValue, currency))}</strong>
        </p>
      </div>
      <div class="page-actions">
        ${
          sharedStocks.length > 1
            ? `<select id="shared-admin-select" aria-label="Choisir le stock de l'administrateur" style="width:auto;min-width:210px;">
                ${sharedStocks
                  .map(
                    (s) => `
                    <option value="${escapeHtml(s.admin_id)}" ${s.admin_id === activeShare.admin_id ? 'selected' : ''}>
                      ${escapeHtml(s.admin_email)}
                    </option>
                  `
                  )
                  .join('')}
              </select>`
            : ''
        }
        ${
          canEdit
            ? `<button type="button" class="btn btn-accent" data-open-movement-modal>
                ${ICONS.arrows}
                <span>Ajouter un mouvement</span>
              </button>
              <button type="button" class="btn btn-primary" data-open-product-modal>
                ${ICONS.plus}
                <span>Ajouter un produit</span>
              </button>`
            : ''
        }
      </div>
    </div>

    <section class="card">
      <search>
        <div class="filter-bar">
          <div class="filter-group filter-group--wide">
            <label for="admin-stock-search">Rechercher un produit</label>
            <input
              id="admin-stock-search"
              type="search"
              placeholder="Nom, catégorie ou unité..."
              value="${escapeHtml(filters.search)}"
            />
          </div>
          <div class="filter-group">
            <label for="admin-stock-category">Catégorie</label>
            <select id="admin-stock-category">
              <option value="all">Toutes les catégories</option>
              ${categories
                .map(
                  (cat) => `
                  <option value="${escapeHtml(cat)}" ${filters.category === cat ? 'selected' : ''}>
                    ${escapeHtml(cat)}
                  </option>
                `
                )
                .join('')}
            </select>
          </div>
          <div class="filter-group filter-group--auto">
            <label class="filter-checkbox-label">
              <input type="checkbox" id="admin-stock-only-alerts" ${filters.onlyAlerts ? 'checked' : ''} />
              <span>Alertes uniquement</span>
            </label>
          </div>
        </div>
      </search>

      <div id="admin-stock-table-zone">
        ${renderSharedStockTableMarkup(filtered, products.length, currency, canEdit)}
      </div>
    </section>

    <section class="card" style="margin-top:1.25rem;" aria-labelledby="admin-stock-movements-title">
      <div class="card-header">
        <div>
          <h2 id="admin-stock-movements-title" class="card-title">Mouvements du stock de l'administrateur</h2>
          <p class="card-subtitle">${movements.length} mouvement(s) enregistré(s)</p>
        </div>
      </div>
      ${
        movements.length === 0
          ? `<div class="empty-state">
              <p>Aucun mouvement enregistré sur ce stock.</p>
            </div>`
          : `<div tabindex="0" role="region" aria-label="Mouvements du stock de l'administrateur" class="table-wrapper responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Produit</th>
                    <th>Type</th>
                    <th>Quantité</th>
                    <th>Prix unitaire</th>
                    <th>Montant</th>
                    <th>Note</th>
                    ${canEdit ? '<th>Actions</th>' : ''}
                  </tr>
                </thead>
                <tbody>
                  ${movements
                    .map((m) => {
                      const prod = productMap.get(m.produit_id);
                      const nom = m.produits?.nom || prod?.nom || 'Produit supprimé';
                      const unite = m.produits?.unite || prod?.unite || '';
                      const isEntry = m.type === 'entree';
                      const total = (Number(m.quantite) || 0) * (Number(m.prix_unitaire) || 0);
                      return `
                        <tr>
                          <th>${escapeHtml(formatDateTime(m.date_mouvement))}</th>
                          <td data-label="Produit"><strong>${escapeHtml(nom)}</strong></td>
                          <td data-label="Type">
                            <span class="badge ${isEntry ? 'badge-success' : 'badge-danger'}">
                              ${isEntry ? 'Entrée' : 'Sortie'}
                            </span>
                          </td>
                          <td data-label="Quantité">${isEntry ? '+' : '-'}${formatNumber(m.quantite)} ${escapeHtml(unite)}</td>
                          <td data-label="Prix unitaire">${escapeHtml(formatCurrency(m.prix_unitaire, currency))}</td>
                          <td data-label="Montant"><strong>${escapeHtml(formatCurrency(total, currency))}</strong></td>
                          <td data-label="Note">${escapeHtml(m.note || '—')}</td>
                          ${
                            canEdit
                              ? `<td data-label="Actions">
                                  <button type="button" class="btn btn-danger-soft btn-sm" data-delete-shared-movement="${escapeHtml(m.id)}" aria-label="Supprimer ce mouvement">
                                    ${ICONS.trash}
                                  </button>
                                </td>`
                              : ''
                          }
                        </tr>
                      `;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>`
      }
    </section>
  `;

  const tableZone = container.querySelector('#admin-stock-table-zone');
  const summaryEl = container.querySelector('#admin-stock-summary');

  function bindTableEvents() {
    if (!canEdit) return;
    tableZone.querySelectorAll('[data-open-product-modal]').forEach((btn) => {
      btn.addEventListener('click', () => handlers.onOpenProductModal(null));
    });
    tableZone.querySelectorAll('[data-move-entry]').forEach((btn) => {
      btn.addEventListener('click', () =>
        handlers.onOpenMovementModal({ produitId: btn.getAttribute('data-move-entry'), type: 'entree' })
      );
    });
    tableZone.querySelectorAll('[data-move-exit]').forEach((btn) => {
      btn.addEventListener('click', () =>
        handlers.onOpenMovementModal({ produitId: btn.getAttribute('data-move-exit'), type: 'sortie' })
      );
    });
    tableZone.querySelectorAll('[data-edit-product]').forEach((btn) => {
      btn.addEventListener('click', () => handlers.onOpenProductModal(btn.getAttribute('data-edit-product')));
    });
    tableZone.querySelectorAll('[data-delete-product]').forEach((btn) => {
      btn.addEventListener('click', () => handlers.onDeleteProduct(btn.getAttribute('data-delete-product')));
    });
  }

  function refreshFilteredTable() {
    const nextFiltered = filterStockProducts(state.adminStockProducts, state.adminStockFilters);
    const nextVal = nextFiltered.reduce((s, p) => s + (Number(p.valeur_stock) || 0), 0);
    summaryEl.innerHTML = `
      ${escapeHtml(activeShare.admin_email)} —
      <span class="badge ${canEdit ? 'badge-success' : 'badge-neutral'}">
        ${canEdit ? 'Lecture et modification' : 'Lecture seule'}
      </span>
      — ${nextFiltered.length} produit(s) — Valeur : <strong>${escapeHtml(formatCurrency(nextVal, state.currency))}</strong>
    `;
    tableZone.innerHTML = renderSharedStockTableMarkup(
      nextFiltered,
      state.adminStockProducts.length,
      state.currency,
      canEdit
    );
    bindTableEvents();
  }

  container.querySelector('#shared-admin-select')?.addEventListener('change', (e) => {
    handlers.onSelectAdmin?.(e.target.value);
  });

  container.querySelector('#admin-stock-search')?.addEventListener('input', (e) => {
    state.adminStockFilters.search = e.target.value;
    refreshFilteredTable();
  });

  container.querySelector('#admin-stock-category')?.addEventListener('change', (e) => {
    state.adminStockFilters.category = e.target.value;
    refreshFilteredTable();
  });

  container.querySelector('#admin-stock-only-alerts')?.addEventListener('change', (e) => {
    state.adminStockFilters.onlyAlerts = e.target.checked;
    refreshFilteredTable();
  });

  if (canEdit) {
    container.querySelectorAll('.page-header [data-open-product-modal]').forEach((btn) => {
      btn.addEventListener('click', () => handlers.onOpenProductModal(null));
    });
    container.querySelectorAll('.page-header [data-open-movement-modal]').forEach((btn) => {
      btn.addEventListener('click', () => handlers.onOpenMovementModal());
    });
    container.querySelectorAll('[data-delete-shared-movement]').forEach((btn) => {
      btn.addEventListener('click', () =>
        handlers.onDeleteMovement?.(btn.getAttribute('data-delete-shared-movement'))
      );
    });
  }

  bindTableEvents();
}
