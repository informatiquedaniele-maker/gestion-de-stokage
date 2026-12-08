import { ICONS } from './icons.js';
import { CURRENCIES, escapeHtml } from '../lib/format.js';

export function renderSettingsView(container, state, handlers) {
  const { user, currency, pendingCount, canInstall, isOnline } = state;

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
        <p class="card-subtitle" style="margin-bottom:1rem;">La devise choisie est synchronisée sur votre compte entre téléphone et ordinateur.</p>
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
          </select>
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
            canInstall
              ? `<button type="button" class="btn btn-accent" id="settings-install-btn">
                  <span>Installer l'application</span>
                </button>`
              : ''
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

  container.querySelector('#save-currency-btn')?.addEventListener('click', () => {
    const val = container.querySelector('#settings-currency').value;
    handlers.onChangeCurrency(val);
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
