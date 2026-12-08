import { ICONS } from './icons.js';
import { escapeHtml, formatCurrency, formatDateTime, formatNumber } from '../lib/format.js';
import { computeDashboardMetrics } from '../services/dashboard.js';
import { CATEGORY_COLORS, renderDashboardCharts } from './charts.js';

export function renderDashboardView(container, state, handlers) {
  const { products, movements, currency, period } = state;
  const metrics = computeDashboardMetrics(products, movements, period);
  const recentMovements = movements.slice(0, 5);

  const periodSubtitle =
    period === 'month'
      ? 'Ce mois-ci (par semaine)'
      : period === '3months'
        ? '3 derniers mois'
        : '12 derniers mois';

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Tableau de bord</h1>
        <p>Vue d'ensemble de votre espace de stockage en temps réel.</p>
      </div>
      <div class="page-actions">
        <div class="period-tabs" role="group" aria-label="Sélecteur de période">
          <button type="button" class="period-tab" data-period="month" aria-pressed="${period === 'month'}">Ce mois</button>
          <button type="button" class="period-tab" data-period="3months" aria-pressed="${period === '3months'}">3 mois</button>
          <button type="button" class="period-tab" data-period="year" aria-pressed="${period === 'year'}">Année</button>
        </div>
        <button type="button" class="btn btn-secondary" data-open-product-modal>
          ${ICONS.plus}
          <span>Nouveau produit</span>
        </button>
        <button type="button" class="btn btn-accent" data-open-movement-modal>
          ${ICONS.arrows}
          <span>Entrée / Sortie</span>
        </button>
      </div>
    </div>

    <section class="kpi-grid" aria-label="Chiffres clés">
      <article class="kpi-card hero">
        <div class="kpi-header">
          <span class="kpi-label">Valeur totale du stock</span>
          <span class="kpi-icon">${ICONS.stock}</span>
        </div>
        <div class="kpi-value">${escapeHtml(formatCurrency(metrics.totalValue, currency))}</div>
        <div class="kpi-sub">Basé sur ${metrics.totalProducts} produit(s) en catalogue</div>
      </article>

      <article class="kpi-card">
        <div class="kpi-header">
          <span class="kpi-label">Nombre de produits</span>
          <span class="kpi-icon">${ICONS.dashboard}</span>
        </div>
        <div class="kpi-value">${formatNumber(metrics.totalProducts)}</div>
        <div class="kpi-sub">${metrics.categoryBreakdown.length} catégorie(s) actives</div>
      </article>

      <article class="kpi-card ${metrics.alertCount > 0 ? 'danger' : ''}">
        <div class="kpi-header">
          <span class="kpi-label">Produits en alerte</span>
          <span class="kpi-icon">${ICONS.alert}</span>
        </div>
        <div class="kpi-value">${formatNumber(metrics.alertCount)}</div>
        <div class="kpi-sub">${metrics.alertCount > 0 ? 'Réapprovisionnement conseillé' : 'Aucun produit critique'}</div>
      </article>

      <article class="kpi-card">
        <div class="kpi-header">
          <span class="kpi-label">Dépenses du mois</span>
          <span class="kpi-icon">${ICONS.arrows}</span>
        </div>
        <div class="kpi-value">${escapeHtml(formatCurrency(metrics.currentMonthExpenses, currency))}</div>
        <div class="kpi-sub">Total des achats (entrées) du mois</div>
      </article>
    </section>

    <section class="charts-grid" aria-label="Graphiques principaux">
      <article class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Évolution de la valeur du stock</h2>
            <p class="card-subtitle">${periodSubtitle}</p>
          </div>
        </div>
        <div class="chart-box">
          <canvas id="chart-value-evolution" aria-label="Courbe d'évolution de la valeur du stock"></canvas>
        </div>
      </article>

      <article class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Répartition par catégorie</h2>
            <p class="card-subtitle">${metrics.categoryMode === 'value' ? 'En valeur en stock' : 'Par nombre de produits'}</p>
          </div>
        </div>
        <div class="donut-layout">
          <div class="donut-box">
            <canvas id="chart-categories" aria-label="Graphique circulaire des catégories"></canvas>
            <div class="donut-center">
              <strong>${escapeHtml(formatCurrency(metrics.totalValue, currency))}</strong>
              <span>Stock total</span>
            </div>
          </div>
          <ul class="category-legend">
            ${
              metrics.categoryBreakdown.length === 0
                ? '<li style="color:var(--text-muted);">Aucune donnée pour le moment.</li>'
                : metrics.categoryBreakdown
                    .slice(0, 6)
                    .map(
                      (c, i) => `
                  <li>
                    <span class="legend-name">
                      <span class="legend-dot" style="background:${CATEGORY_COLORS[i % CATEGORY_COLORS.length]}"></span>
                      <span>${escapeHtml(c.label)}</span>
                    </span>
                    <strong>${c.percentage}%</strong>
                  </li>
                `
                    )
                    .join('')
            }
          </ul>
        </div>
      </article>
    </section>

    <section class="card" style="margin-bottom:1.5rem;">
      <div class="card-header">
        <div>
          <h2 class="card-title">Dépenses (achats) par période</h2>
          <p class="card-subtitle">${periodSubtitle}</p>
        </div>
      </div>
      <div class="chart-box" style="height:240px;">
        <canvas id="chart-monthly-expenses" aria-label="Graphique en barres des dépenses"></canvas>
      </div>
    </section>

    <section class="dashboard-bottom-grid">
      <article class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Produits bientôt épuisés</h2>
            <p class="card-subtitle">Quantité inférieure ou égale au seuil d'alerte</p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-nav="stock">Voir tout le stock</button>
        </div>
        ${
          metrics.lowStockProducts.length === 0
            ? `<div class="empty-state">
                <p>Tous vos produits ont un niveau de stock confortable.</p>
              </div>`
            : `<ul class="alert-list">
                ${metrics.lowStockProducts
                  .slice(0, 6)
                  .map(
                    (p) => `
                    <li class="alert-item">
                      <div class="alert-item-info">
                        <strong>${escapeHtml(p.nom)}</strong>
                        <span>Reste : ${formatNumber(p.quantite_restante)} ${escapeHtml(p.unite)} (seuil : ${formatNumber(p.seuil_alerte)})</span>
                      </div>
                      <button type="button" class="btn btn-danger-soft btn-sm" data-quick-entry="${escapeHtml(p.id)}">
                        + Entrée
                      </button>
                    </li>
                  `
                  )
                  .join('')}
              </ul>`
        }
      </article>

      <article class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Derniers mouvements</h2>
            <p class="card-subtitle">Entrées et sorties récentes</p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-nav="history">Historique</button>
        </div>
        ${
          recentMovements.length === 0
            ? `<div class="empty-state">
                <p>Aucun mouvement enregistré pour le moment.</p>
                <button type="button" class="btn btn-primary btn-sm" data-open-movement-modal>Ajouter un mouvement</button>
              </div>`
            : `<ul class="alert-list">
                ${recentMovements
                  .map((m) => {
                    const prodName = m.produits?.nom || products.find((p) => p.id === m.produit_id)?.nom || 'Produit';
                    const isEntry = m.type === 'entree';
                    return `
                      <li style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;padding:0.75rem 0;border-bottom:1px solid var(--border);">
                        <div>
                          <strong style="display:block;">${escapeHtml(prodName)}</strong>
                          <small style="color:var(--text-muted);">${escapeHtml(formatDateTime(m.date_mouvement))}</small>
                        </div>
                        <span class="badge ${isEntry ? 'badge-success' : 'badge-danger'}">
                          ${isEntry ? '+' : '-'}${formatNumber(m.quantite)}
                        </span>
                      </li>
                    `;
                  })
                  .join('')}
              </ul>`
        }
      </article>
    </section>
  `;

  renderDashboardCharts({
    valueCanvas: container.querySelector('#chart-value-evolution'),
    categoryCanvas: container.querySelector('#chart-categories'),
    expensesCanvas: container.querySelector('#chart-monthly-expenses'),
    metrics,
    currency,
  });

  container.querySelectorAll('[data-period]').forEach((btn) => {
    btn.addEventListener('click', () => handlers.onChangePeriod(btn.getAttribute('data-period')));
  });
  container.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => handlers.onNavigate(btn.getAttribute('data-nav')));
  });
  container.querySelectorAll('[data-open-product-modal]').forEach((btn) => {
    btn.addEventListener('click', () => handlers.onOpenProductModal(null));
  });
  container.querySelectorAll('[data-open-movement-modal]').forEach((btn) => {
    btn.addEventListener('click', () => handlers.onOpenMovementModal());
  });
  container.querySelectorAll('[data-quick-entry]').forEach((btn) => {
    btn.addEventListener('click', () =>
      handlers.onOpenMovementModal({ produitId: btn.getAttribute('data-quick-entry'), type: 'entree' })
    );
  });
}
