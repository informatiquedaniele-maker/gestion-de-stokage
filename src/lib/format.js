export const CURRENCIES = [
  { code: 'EUR', label: 'Euro (€)', symbol: '€' },
  { code: 'USD', label: 'Dollar US ($)', symbol: '$' },
  { code: 'GBP', label: 'Livre sterling (£)', symbol: '£' },
  { code: 'CHF', label: 'Franc suisse (CHF)', symbol: 'CHF' },
  { code: 'CAD', label: 'Dollar canadien ($ CA)', symbol: '$ CA' },
  { code: 'MAD', label: 'Dirham marocain (MAD)', symbol: 'MAD' },
  { code: 'DZD', label: 'Dinar algérien (DA)', symbol: 'DA' },
  { code: 'TND', label: 'Dinar tunisien (DT)', symbol: 'DT' },
  { code: 'XOF', label: 'Franc CFA Ouest (FCFA)', symbol: 'FCFA' },
  { code: 'XAF', label: 'Franc CFA Centre (FCFA)', symbol: 'FCFA' },
  { code: 'JPY', label: 'Yen japonais (¥)', symbol: '¥' },
  { code: 'CNY', label: 'Yuan chinois (¥)', symbol: '¥' },
  { code: 'AUD', label: 'Dollar australien ($ AU)', symbol: '$ AU' },
  { code: 'BRL', label: 'Real brésilien (R$)', symbol: 'R$' },
  { code: 'TRY', label: 'Livre turque (₺)', symbol: '₺' },
  { code: 'INR', label: 'Roupie indienne (₹)', symbol: '₹' },
];

const ZERO_DECIMAL_CURRENCIES = new Set(['XOF', 'XAF', 'JPY']);

export function normalizeCurrencyCode(code) {
  const clean = String(code || 'EUR')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 3);
  return clean.length === 3 ? clean : 'EUR';
}

export function getCurrencySymbol(currency = 'EUR') {
  const code = normalizeCurrencyCode(currency);
  const found = CURRENCIES.find((c) => c.code === code);
  if (found) return found.symbol;
  try {
    const parts = new Intl.NumberFormat('fr-FR', {
      style: 'currency',
      currency: code,
      currencyDisplay: 'narrowSymbol',
    }).formatToParts(0);
    return parts.find((p) => p.type === 'currency')?.value || code;
  } catch {
    return code;
  }
}

export function formatCurrency(value, currency = 'EUR') {
  const num = Number(value) || 0;
  const code = normalizeCurrencyCode(currency);
  const decimals = ZERO_DECIMAL_CURRENCIES.has(code) ? 0 : 2;
  try {
    return new Intl.NumberFormat('fr-FR', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(num);
  } catch {
    return `${num.toFixed(decimals)} ${code}`;
  }
}

export function formatNumber(value) {
  const num = Number(value) || 0;
  return new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function toLocalDateInputValue(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function buildCsv(headers, rows) {
  const escapeCell = (cell) => {
    const text = String(cell ?? '').replaceAll('"', '""');
    return `"${text}"`;
  };
  const lines = [
    headers.map(escapeCell).join(';'),
    ...rows.map((row) => row.map(escapeCell).join(';')),
  ];
  return '\uFEFF' + lines.join('\r\n');
}

export function parseCsv(text) {
  const cleaned = text.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return [];
  const firstLine = cleaned.split(/\r?\n/)[0] || '';
  const delimiter = firstLine.includes(';') ? ';' : ',';

  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i += 1;
      row.push(cell.trim());
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((v) => v !== '')) rows.push(row);
  return rows;
}
