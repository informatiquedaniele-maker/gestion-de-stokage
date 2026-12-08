import Chart from 'chart.js/auto';
import { formatCurrency } from '../lib/format.js';

export const CATEGORY_COLORS = [
  '#F59E0B',
  '#EA580C',
  '#141518',
  '#FBBF24',
  '#6B7280',
  '#10B981',
  '#3B82F6',
  '#8B5CF6',
];

let activeCharts = [];

export function destroyDashboardCharts() {
  for (const chart of activeCharts) {
    chart.destroy();
  }
  activeCharts = [];
}

export function renderDashboardCharts({
  valueCanvas,
  categoryCanvas,
  expensesCanvas,
  metrics,
  currency,
}) {
  destroyDashboardCharts();

  if (valueCanvas) {
    const ctx = valueCanvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 0, 260);
    gradient.addColorStop(0, 'rgba(245, 158, 11, 0.28)');
    gradient.addColorStop(1, 'rgba(245, 158, 11, 0.0)');

    const chart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: metrics.valueEvolution.map((d) => d.label),
        datasets: [
          {
            label: 'Valeur du stock',
            data: metrics.valueEvolution.map((d) => d.value),
            borderColor: '#F59E0B',
            backgroundColor: gradient,
            borderWidth: 3,
            fill: true,
            tension: 0.35,
            pointBackgroundColor: '#EA580C',
            pointRadius: 4,
            pointHoverRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#141518',
            padding: 10,
            callbacks: {
              label: (item) => formatCurrency(item.parsed.y, currency),
            },
          },
        },
        scales: {
          x: { grid: { display: false } },
          y: {
            beginAtZero: true,
            grid: { color: '#F3F4F6' },
            ticks: {
              callback: (v) => formatCurrency(v, currency),
            },
          },
        },
      },
    });
    activeCharts.push(chart);
  }

  if (categoryCanvas) {
    const hasData = metrics.categoryBreakdown.length > 0;
    const labels = hasData ? metrics.categoryBreakdown.map((c) => c.label) : ['Aucun produit'];
    const data = hasData ? metrics.categoryBreakdown.map((c) => c.value) : [1];
    const colors = hasData
      ? metrics.categoryBreakdown.map((_, i) => CATEGORY_COLORS[i % CATEGORY_COLORS.length])
      : ['#E5E7EB'];

    const chart = new Chart(categoryCanvas.getContext('2d'), {
      type: 'doughnut',
      data: {
        labels,
        datasets: [
          {
            data,
            backgroundColor: colors,
            borderWidth: 0,
            hoverOffset: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '70%',
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#141518',
            callbacks: {
              label: (item) => {
                if (!hasData) return 'Aucun produit';
                return metrics.categoryMode === 'value'
                  ? `${item.label} : ${formatCurrency(item.parsed, currency)}`
                  : `${item.label} : ${item.parsed} produit(s)`;
              },
            },
          },
        },
      },
    });
    activeCharts.push(chart);
  }

  if (expensesCanvas) {
    const chart = new Chart(expensesCanvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: metrics.expensesSeries.map((d) => d.label),
        datasets: [
          {
            label: 'Dépenses (achats)',
            data: metrics.expensesSeries.map((d) => d.value),
            backgroundColor: '#141518',
            hoverBackgroundColor: '#EA580C',
            borderRadius: 8,
            maxBarThickness: 42,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#141518',
            callbacks: {
              label: (item) => formatCurrency(item.parsed.y, currency),
            },
          },
        },
        scales: {
          x: { grid: { display: false } },
          y: {
            beginAtZero: true,
            grid: { color: '#F3F4F6' },
            ticks: {
              callback: (v) => formatCurrency(v, currency),
            },
          },
        },
      },
    });
    activeCharts.push(chart);
  }
}
