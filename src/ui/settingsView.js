import { ICONS } from './icons.js';
import { CURRENCIES, escapeHtml, normalizeCurrencyCode } from '../lib/format.js';

export function renderSettingsView(container, state, handlers) {
  const { user, currency, pendingCount, canInstall, isInstalled, isOnline } = state;
  const isCustomCurrency = !CURRENCIES.some((c) => c.code === currency);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Paramètres</h1>
        <p>Configurez votre devise, vos sauvegardes et votre compte synchronisé.</p>
      </div>
    </div>

    <div class="settings-grid">
      <section class="card">
        <h2 class="card-title" style="margin-bottom:0.5rem;">Devise et affichage</h2>
        <p class="card-subtitle" style="margin-bottom:1rem;">Choisissez Euro, Dollar ou toute autre devise. Ce choix est synchronisé entre votre téléphone et votre ordinateur.</p>
        <div class="field">
          <label for="settings-currency">Devise utilisée</label>
          <select id="settings-currency">
            ${CURRENCIES.map(
              (c) => `
              <option value="${c.code}" ${currency === c.code ? 'selected' : ''}>
                ${escapeHtml(c.label)}
              </option>
            `
            ).join('')}
            <option value="CUSTOM" ${isCustomCurrency ? 'selected' : ''}>Autre devise (code ISO 3 lettres)...</option>
          </select>
        </div>
        <div class="field" id="custom-currency-field" ${isCustomCurrency ? '' : 'hidden'}>
          <label for="settings-custom-currency">Code de votre devise (ex. AED, SAR, PLN, GNF)</label>
          <input
            id="settings-custom-currency"
            type="text"
            maxlength="3"
            placeholder="Ex. AED"
            value="${isCustomCurrency ? escapeHtml(currency) : ''}"
            style="text-transform:uppercase;"
          />
        </div>
        <button type="button" class="btn btn-primary" id="save-currency-btn">Enregistrer la devise</button>
      </section>

      <section class="card">
        <h2 class="card-title" style="margin-bottom:0.5rem;">Export & Import des données</h2>
        <p class="card-subtitle" style="margin-bottom:1rem;">Sauvegardez votre inventaire ou importez des produits depuis un fichier JSON ou CSV.</p>
        <div style="display:flex;flex-wrap:wrap;gap:0.65rem;margin-bottom:1rem;">
          <button type="button" class="btn btn-secondary" id="export-csv-btn">
            ${ICONS.download}
            <span>Exporter Stock (CSV)</span>
          </button>
          <button type="button" class="btn btn-secondary" id="export-json-btn">
            ${ICONS.download}
            <span>Sauvegarde complète (JSON)</span>
          </button>
        </div>
        <div class="field" style="margin-bottom:0.5rem;">
          <label for="import-file">Importer un fichier (.json ou .csv)</label>
          <input id="import-file" type="file" accept=".json,.csv" />
        </div>
        <button type="button" class="btn btn-accent" id="import-data-btn">
          ${ICONS.upload}
          <span>Importer dans mon stock</span>
        </button>
      </section>

      <section class="card">
        <h2 class="card-title" style="margin-bottom:0.5rem;">Synchronisation & Application</h2>
        <p class="card-subtitle" style="margin-bottom:1rem;">
          État : <strong>${isOnline ? 'En ligne (synchronisé)' : 'Hors ligne'}</strong>
          ${pendingCount > 0 ? ` — ${pendingCount} modification(s) en attente` : ''}
        </p>
        <div style="display:flex;flex-wrap:wrap;gap:0.65rem;">
          <button type="button" class="btn btn-secondary" id="manual-sync-btn">
            ${ICONS.sync}
            <span>Synchroniser maintenant</span>
          </button>
          ${
            isInstalled
              ? `<span class="badge badge-success" style="min-height:48px;padding:0 1rem;">Application déjà installée</span>`
              : `<button type="button" class="btn btn-accent" id="settings-install-btn">
                  <span>${canInstall ? "Installer l'application" : "Installer l'application (guide)"}</span>
                </button>`
          }
        </div>
      </section>

      <section class="card">
        <h2 class="card-title" style="margin-bottom:0.5rem;">Compte connecté</h2>
        <p class="card-subtitle" style="margin-bottom:1rem;">
          Connecté en tant que <strong>${escapeHtml(user?.email || '')}</strong>
        </p>
        <button type="button" class="btn btn-danger" id="logout-btn">
          ${ICONS.logout}
          <span>Se déconnecter</span>
        </button>
      </section>
    </div>
  `;

  const currencySelect = container.querySelector('#settings-currency');
  const customField = container.querySelector('#custom-currency-field');
  const customInput = container.querySelector('#settings-custom-currency');

  currencySelect?.addEventListener('change', () => {
    const isCustom = currencySelect.value === 'CUSTOM';
    if (customField) customField.hidden = !isCustom;
    if (!isCustom) {
      handlers.onChangeCurrency(currencySelect.value);
    } else {
      customInput?.focus();
    }
  });

  container.querySelector('#save-currency-btn')?.addEventListener('click', () => {
    if (currencySelect?.value === 'CUSTOM') {
      const raw = (customInput?.value || '').trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(raw)) {
        handlers.onNotify('Saisissez un code devise valide sur 3 lettres (ex. USD, AED, PLN).', 'error');
        customInput?.focus();
        return;
      }
      handlers.onChangeCurrency(normalizeCurrencyCode(raw));
      return;
    }
    handlers.onChangeCurrency(currencySelect.value);
  });

  container.querySelector('#export-csv-btn')?.addEventListener('click', () => handlers.onExportCsv());
  container.querySelector('#export-json-btn')?.addEventListener('click', () => handlers.onExportJson());

  container.querySelector('#import-data-btn')?.addEventListener('click', async () => {
    const input = container.querySelector('#import-file');
    const file = input?.files?.[0];
    if (!file) {
      handlers.onNotify('Veuillez choisir un fichier .json ou .csv à importer.', 'error');
      return;
    }
    await handlers.onImportFile(file);
    input.value = '';
  });

  container.querySelector('#manual-sync-btn')?.addEventListener('click', () => handlers.onManualSync());
  container.querySelector('#settings-install-btn')?.addEventListener('click', () => handlers.onInstallApp());
  container.querySelector('#logout-btn')?.addEventListener('click', () => handlers.onLogout());
}
