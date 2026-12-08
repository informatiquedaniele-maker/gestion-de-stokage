import { ICONS } from './icons.js';
import { escapeHtml, formatCurrency, formatDateTime, formatNumber } from '../lib/format.js';
import { filterMovements } from '../services/movements.js';

export function renderHistoryView(container, state, handlers) {
  const { products, movements, currency, historyFilters } = state;
  const filtered = filterMovements(movements, historyFilters);

  const productMap = new Map(products.map((p) => [p.id, p]));

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Historique des mouvements</h1>
        <p>${filtered.length} mouvement(s) correspondant aux filtres.</p>
      </div>
      <div class="page-actions">
        <button type="button" class="btn btn-accent" data-open-movement-modal>
          ${ICONS.plus}
          <span>Nouveau mouvement</span>
        </button>
      </div>
    </div>

    <section class="card">
      <search>
        <div class="filter-bar">
          <div class="filter-group">
            <label for="hist-product">Produit</label>
            <select id="hist-product">
              <option value="">Tous les produits</option>
              ${products
                .map(
                  (p) => `
                  <option value="${escapeHtml(p.id)}" ${historyFilters.produitId === p.id ? 'selected' : ''}>
                    ${escapeHtml(p.nom)}
                  </option>
                `
                )
                .join('')}
            </select>
          </div>
          <div class="filter-group">
            <label for="hist-type">Type</label>
            <select id="hist-type">
              <option value="all" ${historyFilters.type === 'all' ? 'selected' : ''}>Tous (Entrées et Sorties)</option>
              <option value="entree" ${historyFilters.type === 'entree' ? 'selected' : ''}>Entrées uniquement</option>
              <option value="sortie" ${historyFilters.type === 'sortie' ? 'selected' : ''}>Sorties uniquement</option>
            </select>
          </div>
          <div class="filter-group">
            <label for="hist-start">Du</label>
            <input id="hist-start" type="date" value="${escapeHtml(historyFilters.startDate)}" />
          </div>
          <div class="filter-group">
            <label for="hist-end">Au</label>
            <input id="hist-end" type="date" value="${escapeHtml(historyFilters.endDate)}" />
          </div>
          <div class="filter-group" style="flex:0 0 auto;min-width:auto;">
            <button type="button" class="btn btn-secondary" id="hist-reset">Réinitialiser</button>
          </div>
        </div>
      </search>

      ${
        filtered.length === 0
          ? `<div class="empty-state">
              <p>Aucun mouvement trouvé pour ces critères.</p>
            </div>`
          : `<div tabindex="0" role="region" aria-label="Historique des mouvements" class="table-wrapper responsive-table">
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
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${filtered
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
                          <td data-label="Actions">
                            <button type="button" class="btn btn-danger-soft btn-sm" data-delete-movement="${escapeHtml(m.id)}" aria-label="Supprimer ce mouvement">
                              ${ICONS.trash}
                            </button>
                          </td>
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

  container.querySelector('#hist-product')?.addEventListener('change', (e) => {
    handlers.onFilterChange({ produitId: e.target.value });
  });
  container.querySelector('#hist-type')?.addEventListener('change', (e) => {
    handlers.onFilterChange({ type: e.target.value });
  });
  container.querySelector('#hist-start')?.addEventListener('change', (e) => {
    handlers.onFilterChange({ startDate: e.target.value });
  });
  container.querySelector('#hist-end')?.addEventListener('change', (e) => {
    handlers.onFilterChange({ endDate: e.target.value });
  });
  container.querySelector('#hist-reset')?.addEventListener('click', () => {
    handlers.onFilterChange({ produitId: '', type: 'all', startDate: '', endDate: '' });
  });
  container.querySelector('[data-open-movement-modal]')?.addEventListener('click', () => {
    handlers.onOpenMovementModal();
  });
  container.querySelectorAll('[data-delete-movement]').forEach((btn) => {
    btn.addEventListener('click', () => handlers.onDeleteMovement(btn.getAttribute('data-delete-movement')));
  });
}
