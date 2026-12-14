let deferredPrompt = null;

export function isStandaloneMode() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

export function isIosSafari() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return isIos && !isStandaloneMode();
}

export function canOfferInstall() {
  if (isStandaloneMode()) return false;
  return Boolean(deferredPrompt) || isIosSafari();
}

export function initPwa({ onInstallAvailabilityChange, onNetworkChange } = {}) {
  if (typeof window === 'undefined') return;

  const isDev = Boolean(import.meta.env?.DEV);

  if ('serviceWorker' in navigator) {
    if (isDev) {
      // Ne pas enregistrer de Service Worker en mode développement Vite
      navigator.serviceWorker.getRegistrations().then((regs) => {
        regs.forEach((r) => r.unregister());
      });
    } else {
      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      });

      window.addEventListener('load', () => {
        navigator.serviceWorker
          .register('/sw.js', { updateViaCache: 'none' })
          .then((reg) => reg.update().catch(() => {}))
          .catch((err) => {
            console.warn('Enregistrement du service worker impossible :', err);
          });
      });
    }
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    onInstallAvailabilityChange?.(canOfferInstall());
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    onInstallAvailabilityChange?.(false);
  });

  window.addEventListener('online', () => onNetworkChange?.(true));
  window.addEventListener('offline', () => onNetworkChange?.(false));

  onInstallAvailabilityChange?.(canOfferInstall());
}

export async function triggerInstallPrompt(helpDialogElement) {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      deferredPrompt = null;
    }
    return outcome;
  }
  if (helpDialogElement) {
    helpDialogElement.showModal();
    return 'guide';
  }
  return 'unavailable';
}
