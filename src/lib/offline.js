const CACHE_PREFIX = 'stockflow_cache_v1_';
const QUEUE_PREFIX = 'stockflow_queue_v1_';
const PREF_PREFIX = 'stockflow_prefs_v1_';

function safeParse(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function loadCachedData(userId) {
  if (!userId) return { products: [], movements: [], updatedAt: null };
  return safeParse(localStorage.getItem(`${CACHE_PREFIX}${userId}`), {
    products: [],
    movements: [],
    updatedAt: null,
  });
}

export function saveCachedData(userId, data) {
  if (!userId) return;
  localStorage.setItem(
    `${CACHE_PREFIX}${userId}`,
    JSON.stringify({
      products: data.products || [],
      movements: data.movements || [],
      updatedAt: new Date().toISOString(),
    })
  );
}

export function loadPrefs(userId) {
  if (!userId) return { currency: 'EUR' };
  return safeParse(localStorage.getItem(`${PREF_PREFIX}${userId}`), {
    currency: 'EUR',
  });
}

export function savePrefs(userId, prefs) {
  if (!userId) return;
  localStorage.setItem(`${PREF_PREFIX}${userId}`, JSON.stringify(prefs));
}

export function loadSyncQueue(userId) {
  if (!userId) return [];
  return safeParse(localStorage.getItem(`${QUEUE_PREFIX}${userId}`), []);
}

export function saveSyncQueue(userId, queue) {
  if (!userId) return;
  localStorage.setItem(`${QUEUE_PREFIX}${userId}`, JSON.stringify(queue));
}

export function enqueueOperation(userId, operation) {
  const queue = loadSyncQueue(userId);
  queue.push({
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
    ...operation,
  });
  saveSyncQueue(userId, queue);
  return queue;
}

export function isOfflineError(error) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  const msg = String(error?.message || error || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('offline')
  );
}
