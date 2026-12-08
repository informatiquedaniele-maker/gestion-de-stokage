import { ICONS } from './icons.js';
import { escapeHtml, formatCurrency, formatNumber } from '../lib/format.js';
import { filterStockProducts } from '../services/dashboard.js';
import { isLowStock } from '../services/products.js';

function renderStockTableMarkup(filtered, totalProductsCount, currency) {
  if (filtered.length === 0) {
    return `<div class="empty-state">
      <p>${totalProductsCount === 0 ? 'Votre stock est vide pour le moment.' : 'Aucun produit ne correspond à votre recherche.'}</p>
      <button type="button" class="btn btn-primary" data-open-product-modal>
        ${ICONS.plus}
        <span>Créer votre premier produit</span>
      </button>
    </div>`;
  }

  return `<div tabindex="0" role="region" aria-label="Tableau du stock" class="table-wrapper responsive-table">
    <table>
      <thead>
        <tr>
          <th>Produit</th>
          <th>Catégorie</th>
          <th>Quantité restante</th>
          <th>Prix unitaire</th>
          <th>Valeur en stock</th>
          <th>Actions</th>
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
                      ? `<span class="badge badge-danger" style="margin-top:0.25rem;">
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
                <td data-label="Actions">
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
                </td>
              </tr>
            `;
          })
          .join('')}
      </tbody>
    </table>
  </div>`;
}

export function renderStockView(container, state, handlers) {
  const { products, currency, stockFilters } = state;
  const categories = Array.from(new Set(products.map((p) => p.categorie).filter(Boolean))).sort();
  const filtered = filterStockProducts(products, stockFilters);
  const totalFilteredValue = filtered.reduce((s, p) => s + (Number(p.valeur_stock) || 0), 0);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Liste du stock</h1>
        <p id="stock-summary">${filtered.length} produit(s) affiché(s) — Valeur : <strong>${escapeHtml(formatCurrency(totalFilteredValue, currency))}</strong></p>
      </div>
      <div class="page-actions">
        <button type="button" class="btn btn-accent" data-open-movement-modal>
          ${ICONS.arrows}
          <span>Ajouter un mouvement</span>
        </button>
        <button type="button" class="btn btn-primary" data-open-product-modal>
          ${ICONS.plus}
          <span>Ajouter un produit</span>
        </button>
      </div>
    </div>

    <section class="card">
      <search>
        <div class="filter-bar">
          <div class="filter-group" style="flex:2;">
            <label for="stock-search">Rechercher un produit</label>
            <input
              id="stock-search"
              type="search"
              placeholder="Nom, catégorie ou unité..."
              value="${escapeHtml(stockFilters.search)}"
            />
          </div>
          <div class="filter-group">
            <label for="stock-category">Catégorie</label>
            <select id="stock-category">
              <option value="all">Toutes les catégories</option>
              ${categories
                .map(
                  (cat) => `
                  <option value="${escapeHtml(cat)}" ${stockFilters.category === cat ? 'selected' : ''}>
                    ${escapeHtml(cat)}
                  </option>
                `
                )
                .join('')}
            </select>
          </div>
          <div class="filter-group" style="flex:0 0 auto;min-width:auto;">
            <label style="display:flex;align-items:center;gap:0.5rem;min-height:48px;cursor:pointer;color:var(--text);">
              <input type="checkbox" id="stock-only-alerts" ${stockFilters.onlyAlerts ? 'checked' : ''} style="width:20px;height:20px;min-height:auto;accent-color:var(--danger);" />
              <span>Alertes uniquement</span>
            </label>
          </div>
        </div>
      </search>

      <div id="stock-table-zone">
        ${renderStockTableMarkup(filtered, products.length, currency)}
      </div>
    </section>
  `;

  const tableZone = container.querySelector('#stock-table-zone');
  const summaryEl = container.querySelector('#stock-summary');

  function bindTableEvents() {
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
    const nextFiltered = filterStockProducts(state.products, state.stockFilters);
    const nextVal = nextFiltered.reduce((s, p) => s + (Number(p.valeur_stock) || 0), 0);
    summaryEl.innerHTML = `${nextFiltered.length} produit(s) affiché(s) — Valeur : <strong>${escapeHtml(formatCurrency(nextVal, state.currency))}</strong>`;
    tableZone.innerHTML = renderStockTableMarkup(nextFiltered, state.products.length, state.currency);
    bindTableEvents();
  }

  container.querySelector('#stock-search')?.addEventListener('input', (e) => {
    state.stockFilters.search = e.target.value;
    refreshFilteredTable();
  });

  container.querySelector('#stock-category')?.addEventListener('change', (e) => {
    state.stockFilters.category = e.target.value;
    refreshFilteredTable();
  });

  container.querySelector('#stock-only-alerts')?.addEventListener('change', (e) => {
    state.stockFilters.onlyAlerts = e.target.checked;
    refreshFilteredTable();
  });

  container.querySelectorAll('.page-header [data-open-product-modal]').forEach((btn) => {
    btn.addEventListener('click', () => handlers.onOpenProductModal(null));
  });
  container.querySelectorAll('.page-header [data-open-movement-modal]').forEach((btn) => {
    btn.addEventListener('click', () => handlers.onOpenMovementModal());
  });

  bindTableEvents();
}
