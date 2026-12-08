import { describe, it, expect } from 'vitest';
import { filterStockProducts, computeDashboardMetrics } from '../src/services/dashboard.js';
import { exportStockToCsv, exportStockToJson } from '../src/services/sync.js';

describe('Étapes 5 & 6 — Liste du stock & Tableau de bord', () => {
  const products = [
    {
      id: 'p1',
      nom: 'Café Grain',
      categorie: 'Boissons',
      prix_unitaire: 20,
      unite: 'kg',
      seuil_alerte: 5,
      quantite_restante: 2,
      valeur_stock: 40,
    },
    {
      id: 'p2',
      nom: 'Câble USB-C',
      categorie: 'Électronique',
      prix_unitaire: 10,
      unite: 'pièce',
      seuil_alerte: 3,
      quantite_restante: 12,
      valeur_stock: 120,
    },
  ];

  const movements = [
    {
      id: 'm1',
      produit_id: 'p1',
      type: 'entree',
      quantite: 5,
      prix_unitaire: 20,
      date_mouvement: '2026-11-10T10:00:00Z',
    },
    {
      id: 'm2',
      produit_id: 'p1',
      type: 'sortie',
      quantite: 3,
      prix_unitaire: 20,
      date_mouvement: '2026-12-03T10:00:00Z',
    },
    {
      id: 'm3',
      produit_id: 'p2',
      type: 'entree',
      quantite: 12,
      prix_unitaire: 10,
      date_mouvement: '2026-12-04T10:00:00Z',
    },
  ];

  it('filtre la liste du stock par recherche, catégorie et alerte', () => {
    expect(filterStockProducts(products, { search: 'cafe' })).toHaveLength(1);
    expect(filterStockProducts(products, { category: 'Électronique' })).toHaveLength(1);
    expect(filterStockProducts(products, { onlyAlerts: true })).toHaveLength(1);
    expect(filterStockProducts(products, { onlyAlerts: true })[0].id).toBe('p1');
  });

  it('calcule les indicateurs du tableau de bord et les séries graphiques', () => {
    const now = new Date('2026-12-08T12:00:00Z');
    const metrics = computeDashboardMetrics(products, movements, '3months', now);

    expect(metrics.totalValue).toBe(160);
    expect(metrics.totalProducts).toBe(2);
    expect(metrics.alertCount).toBe(1);
    expect(metrics.currentMonthExpenses).toBe(120); // p2 entrée 12 * 10 en décembre
    expect(metrics.expensesSeries).toHaveLength(3);
    expect(metrics.valueEvolution).toHaveLength(3);
    expect(metrics.valueEvolution[2].value).toBe(160);
    expect(metrics.categoryBreakdown[0].label).toBe('Électronique');
    expect(metrics.categoryBreakdown[0].percentage).toBe(75);
  });

  it('exporte les données en JSON et CSV', () => {
    const json = JSON.parse(exportStockToJson(products, movements, 'EUR'));
    expect(json.produits).toHaveLength(2);
    expect(json.mouvements).toHaveLength(3);

    const csv = exportStockToCsv(products);
    expect(csv).toContain('Café Grain');
    expect(csv).toContain('Câble USB-C');
  });
});
