import { isLowStock } from './products.js';

function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function filterStockProducts(products = [], { search = '', category = 'all', onlyAlerts = false } = {}) {
  const q = normalizeText(search.trim());
  return products.filter((p) => {
    if (category && category !== 'all' && p.categorie !== category) {
      return false;
    }
    if (onlyAlerts && !isLowStock(p)) {
      return false;
    }
    if (q) {
      const hay = normalizeText(`${p.nom} ${p.categorie} ${p.unite}`);
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

function endOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

export function buildTimeBuckets(period = 'month', now = new Date()) {
  const buckets = [];

  if (period === 'month') {
    const year = now.getFullYear();
    const month = now.getMonth();
    const lastDay = new Date(year, month + 1, 0).getDate();
    const ranges = [
      [1, 7, 'Sem. 1'],
      [8, 14, 'Sem. 2'],
      [15, 21, 'Sem. 3'],
      [22, lastDay, 'Sem. 4'],
    ];
    for (const [d1, d2, label] of ranges) {
      buckets.push({
        label,
        start: startOfDay(new Date(year, month, d1)),
        end: endOfDay(new Date(year, month, d2)),
      });
    }
    return buckets;
  }

  const monthCount = period === '3months' ? 3 : 12;
  const formatter = new Intl.DateTimeFormat('fr-FR', { month: 'short' });
  for (let i = monthCount - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const start = new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
    const end = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
    const rawLabel = formatter.format(d).replace('.', '');
    const label = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1);
    buckets.push({
      label: period === 'year' ? `${label} ${String(d.getFullYear()).slice(2)}` : label,
      start,
      end,
    });
  }
  return buckets;
}

export function computeDashboardMetrics(products = [], movements = [], period = 'month', now = new Date()) {
  const totalValue = products.reduce((sum, p) => sum + (Number(p.valeur_stock) || 0), 0);
  const totalProducts = products.length;
  const lowStockProducts = products
    .filter((p) => isLowStock(p))
    .sort((a, b) => {
      const ratioA = Number(a.quantite_restante) / Math.max(Number(a.seuil_alerte), 1);
      const ratioB = Number(b.quantite_restante) / Math.max(Number(b.seuil_alerte), 1);
      return ratioA - ratioB;
    });

  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).getTime();
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999).getTime();

  let currentMonthExpenses = 0;
  for (const m of movements) {
    if (m.type !== 'entree') continue;
    const t = new Date(m.date_mouvement).getTime();
    if (t >= monthStart && t <= monthEnd) {
      currentMonthExpenses += (Number(m.quantite) || 0) * (Number(m.prix_unitaire) || 0);
    }
  }

  // Barres : dépenses (achats = entrées) par tranche temporelle
  const buckets = buildTimeBuckets(period, now);
  const expensesSeries = buckets.map((bucket) => {
    const startMs = bucket.start.getTime();
    const endMs = bucket.end.getTime();
    let total = 0;
    for (const m of movements) {
      if (m.type !== 'entree') continue;
      const t = new Date(m.date_mouvement).getTime();
      if (t >= startMs && t <= endMs) {
        total += (Number(m.quantite) || 0) * (Number(m.prix_unitaire) || 0);
      }
    }
    return {
      label: bucket.label,
      value: Math.round(total * 100) / 100,
    };
  });

  // Courbe : évolution de la valeur du stock dans le temps
  const priceByProduct = new Map(products.map((p) => [p.id, Number(p.prix_unitaire) || 0]));
  const valueEvolution = buckets.map((bucket) => {
    const cutoff = bucket.end.getTime();
    const qtyByProduct = new Map();
    for (const m of movements) {
      const t = new Date(m.date_mouvement).getTime();
      if (t > cutoff) continue;
      const prev = qtyByProduct.get(m.produit_id) || 0;
      const q = Number(m.quantite) || 0;
      qtyByProduct.set(m.produit_id, m.type === 'entree' ? prev + q : prev - q);
    }
    let val = 0;
    for (const [pid, qty] of qtyByProduct.entries()) {
      if (qty > 0) {
        val += qty * (priceByProduct.get(pid) || 0);
      }
    }
    return {
      label: bucket.label,
      value: Math.round(val * 100) / 100,
    };
  });

  // Circulaire : répartition du stock par catégorie
  const catMap = new Map();
  for (const p of products) {
    const cat = p.categorie || 'Autre';
    const val = Math.max(0, Number(p.valeur_stock) || 0);
    catMap.set(cat, (catMap.get(cat) || 0) + val);
  }
  let categoryEntries = Array.from(catMap.entries()).filter(([, v]) => v > 0);
  let categoryMode = 'value';

  // Si valeur totale nulle (ex: produits sans prix ou quantité 0), afficher la répartition par nombre de produits
  if (categoryEntries.length === 0 && products.length > 0) {
    categoryMode = 'count';
    const countMap = new Map();
    for (const p of products) {
      const cat = p.categorie || 'Autre';
      countMap.set(cat, (countMap.get(cat) || 0) + 1);
    }
    categoryEntries = Array.from(countMap.entries());
  }

  categoryEntries.sort((a, b) => b[1] - a[1]);
  const catTotal = categoryEntries.reduce((s, [, v]) => s + v, 0);
  const categoryBreakdown = categoryEntries.map(([label, value]) => ({
    label,
    value: Math.round(value * 100) / 100,
    percentage: catTotal > 0 ? Math.round((value / catTotal) * 100) : 0,
  }));

  return {
    totalValue: Math.round(totalValue * 100) / 100,
    totalProducts,
    alertCount: lowStockProducts.length,
    currentMonthExpenses: Math.round(currentMonthExpenses * 100) / 100,
    lowStockProducts,
    expensesSeries,
    valueEvolution,
    categoryBreakdown,
    categoryMode,
  };
}
