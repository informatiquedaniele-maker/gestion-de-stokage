import { escapeHtml, formatNumber, getCurrencySymbol, toLocalDateInputValue } from '../lib/format.js';
import { DEFAULT_CATEGORIES, DEFAULT_UNITS } from '../services/products.js';
import { enhanceDialog, setupFormValidation } from './dialogs.js';

export function renderModalsMarkup() {
  return `
    <!-- Modale Produit (Ajouter / Modifier) -->
    <dialog id="product-dialog" closedby="any" aria-labelledby="product-dialog-title">
      <div class="dialog-header">
        <h1 id="product-dialog-title">Ajouter un produit</h1>
        <form method="dialog">
          <button class="dialog-close" type="submit" aria-label="Fermer">×</button>
        </form>
      </div>
      <div class="dialog-body">
        <div id="product-form-error" class="form-alert error" hidden role="alert"></div>
        <form id="product-form" novalidate>
          <input type="hidden" name="id" id="prod-id" />

          <div class="field">
            <label for="prod-nom">Nom du produit *</label>
            <input id="prod-nom" name="nom" type="text" required autofocus placeholder="Ex. Bouteille d'eau 1,5L" data-error="prod-nom-err" />
            <div id="prod-nom-err" class="error-msg">Le nom du produit est obligatoire.</div>
          </div>

          <div class="field">
            <label for="prod-categorie">Catégorie *</label>
            <input id="prod-categorie" name="categorie" type="text" list="category-suggestions" required value="Autre" data-error="prod-cat-err" />
            <datalist id="category-suggestions">
              ${DEFAULT_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}"></option>`).join('')}
            </datalist>
            <div id="prod-cat-err" class="error-msg">Indiquez une catégorie.</div>
          </div>

          <div class="field">
            <label for="prod-prix" id="prod-prix-label">Prix unitaire *</label>
            <input id="prod-prix" name="prix_unitaire" type="number" step="0.01" min="0" required value="0" data-error="prod-prix-err" />
            <div id="prod-prix-err" class="error-msg">Le prix doit être positif ou nul.</div>
          </div>

          <div class="field">
            <label for="prod-unite">Unité *</label>
            <input id="prod-unite" name="unite" type="text" list="unit-suggestions" required value="pièce" />
            <datalist id="unit-suggestions">
              ${DEFAULT_UNITS.map((u) => `<option value="${escapeHtml(u)}"></option>`).join('')}
            </datalist>
          </div>

          <div class="field">
            <label for="prod-seuil">Seuil d'alerte</label>
            <span id="prod-seuil-hint" class="hint">La ligne passe en rouge lorsque le stock descend à ce niveau ou en dessous (0 = pas d'alerte).</span>
            <input id="prod-seuil" name="seuil_alerte" type="number" step="0.01" min="0" value="5" aria-describedby="prod-seuil-hint" />
          </div>

          <div class="dialog-footer">
            <button type="button" class="btn btn-secondary" data-close-dialog="product-dialog">Annuler</button>
            <button type="submit" class="btn btn-primary" id="prod-submit-btn">Enregistrer</button>
          </div>
        </form>
      </div>
    </dialog>

    <!-- Modale Mouvement (Entrée / Sortie) -->
    <dialog id="movement-dialog" closedby="any" aria-labelledby="movement-dialog-title">
      <div class="dialog-header">
        <h1 id="movement-dialog-title">Ajouter un mouvement</h1>
        <form method="dialog">
          <button class="dialog-close" type="submit" aria-label="Fermer">×</button>
        </form>
      </div>
      <div class="dialog-body">
        <div id="movement-form-error" class="form-alert error" hidden role="alert"></div>
        <form id="movement-form" novalidate>
          <div class="field">
            <label for="mov-produit">Produit *</label>
            <select id="mov-produit" name="produit_id" required autofocus data-error="mov-prod-err"></select>
            <span id="mov-stock-info" class="hint"></span>
            <div id="mov-prod-err" class="error-msg">Veuillez choisir un produit.</div>
          </div>

          <fieldset class="type-toggle-group">
            <legend>Type de mouvement *</legend>
            <div class="type-option">
              <input type="radio" id="mov-type-entree" name="type" value="entree" checked />
              <label for="mov-type-entree">+ Entrée (Ajout)</label>
            </div>
            <div class="type-option">
              <input type="radio" id="mov-type-sortie" name="type" value="sortie" />
              <label for="mov-type-sortie">- Sortie (Retrait)</label>
            </div>
          </fieldset>

          <div class="field">
            <label for="mov-quantite">Quantité *</label>
            <input id="mov-quantite" name="quantite" type="number" step="0.01" min="0.01" required placeholder="1" data-error="mov-qty-err" />
            <div id="mov-qty-err" class="error-msg">La quantité doit être supérieure à 0 et ne pas dépasser le stock disponible en sortie.</div>
          </div>

          <div class="field">
            <label for="mov-prix" id="mov-prix-label">Prix unitaire</label>
            <input id="mov-prix" name="prix_unitaire" type="number" step="0.01" min="0" value="0" />
          </div>

          <div class="field">
            <label for="mov-date">Date *</label>
            <input id="mov-date" name="date_mouvement" type="date" required />
          </div>

          <div class="field">
            <label for="mov-note">Note (optionnel)</label>
            <input id="mov-note" name="note" type="text" placeholder="Ex. Livraison fournisseur, Vente client..." />
          </div>

          <div class="dialog-footer">
            <button type="button" class="btn btn-secondary" data-close-dialog="movement-dialog">Annuler</button>
            <button type="submit" class="btn btn-accent" id="mov-submit-btn">Valider le mouvement</button>
          </div>
        </form>
      </div>
    </dialog>

    <!-- Modale Confirmation de suppression -->
    <dialog id="confirm-dialog" closedby="any" aria-labelledby="confirm-dialog-title">
      <div class="dialog-header">
        <h1 id="confirm-dialog-title">Confirmer la suppression</h1>
        <form method="dialog">
          <button class="dialog-close" type="submit" aria-label="Fermer">×</button>
        </form>
      </div>
      <div class="dialog-body">
        <p id="confirm-dialog-message" style="margin-top:0;"></p>
        <form method="dialog" class="dialog-footer">
          <button class="btn btn-secondary" value="cancel" autofocus>Annuler</button>
          <button class="btn btn-danger" value="confirm" id="confirm-delete-btn">Supprimer</button>
        </form>
      </div>
    </dialog>

    <!-- Modale Instructions d'installation PWA (iPhone / Android / Ordinateur) -->
    <dialog id="ios-install-dialog" closedby="any" aria-labelledby="ios-install-title">
      <div class="dialog-header">
        <h1 id="ios-install-title">Installer l'application</h1>
        <form method="dialog">
          <button class="dialog-close" type="submit" aria-label="Fermer">×</button>
        </form>
      </div>
      <div class="dialog-body">
        <p style="margin-top:0;">Pour installer <strong>StockFlow</strong> sur votre appareil :</p>
        <ul style="padding-left:1.25rem;line-height:1.7;margin-bottom:0;">
          <li><strong>iPhone / iPad (Safari) :</strong> appuyez sur <strong>Partager</strong> puis choisissez <strong>« Sur l'écran d'accueil »</strong>.</li>
          <li><strong>Android (Chrome) :</strong> appuyez sur le menu <strong>⋮</strong> en haut à droite puis sur <strong>« Installer l'application »</strong> (ou « Ajouter à l'écran d'accueil »).</li>
          <li><strong>Ordinateur (Chrome / Edge) :</strong> cliquez sur l'icône d'installation dans la barre d'adresse à droite.</li>
        </ul>
        <form method="dialog" class="dialog-footer">
          <button class="btn btn-primary" value="ok" autofocus>J'ai compris</button>
        </form>
      </div>
    </dialog>
  `;
}

export function initModals(root, { getProducts, getCurrency, onSaveProduct, onSaveMovement }) {
  const productDialog = root.querySelector('#product-dialog');
  const movementDialog = root.querySelector('#movement-dialog');
  const confirmDialog = root.querySelector('#confirm-dialog');
  const iosDialog = root.querySelector('#ios-install-dialog');

  [productDialog, movementDialog, confirmDialog, iosDialog].forEach(enhanceDialog);
  setupFormValidation(productDialog);
  setupFormValidation(movementDialog);

  root.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      root.querySelector(`#${btn.getAttribute('data-close-dialog')}`)?.close('cancel');
    });
  });

  // ---- Logique Produit ----
  const prodForm = root.querySelector('#product-form');
  const prodError = root.querySelector('#product-form-error');

  function openProductModal(product = null) {
    prodError.hidden = true;
    prodForm.reset();
    const symbol = getCurrencySymbol(getCurrency?.() || 'EUR');
    const prixLabel = root.querySelector('#prod-prix-label');
    if (prixLabel) prixLabel.textContent = `Prix unitaire (${symbol}) *`;
    root.querySelector('#product-dialog-title').textContent = product
      ? 'Modifier le produit'
      : 'Ajouter un produit';
    root.querySelector('#prod-id').value = product?.id || '';
    root.querySelector('#prod-nom').value = product?.nom || '';
    root.querySelector('#prod-categorie').value = product?.categorie || 'Autre';
    root.querySelector('#prod-prix').value = product?.prix_unitaire ?? 0;
    root.querySelector('#prod-unite').value = product?.unite || 'pièce';
    root.querySelector('#prod-seuil').value = product?.seuil_alerte ?? 5;
    productDialog.showModal();
  }

  prodForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    prodError.hidden = true;
    if (!prodForm.reportValidity()) return;

    const fd = new FormData(prodForm);
    const submitBtn = root.querySelector('#prod-submit-btn');
    submitBtn.disabled = true;
    try {
      await onSaveProduct({
        id: fd.get('id') || null,
        nom: fd.get('nom'),
        categorie: fd.get('categorie'),
        prix_unitaire: fd.get('prix_unitaire'),
        unite: fd.get('unite'),
        seuil_alerte: fd.get('seuil_alerte'),
      });
      productDialog.close('saved');
    } catch (err) {
      prodError.textContent = err.message;
      prodError.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  });

  // ---- Logique Mouvement ----
  const movForm = root.querySelector('#movement-form');
  const movError = root.querySelector('#movement-form-error');
  const movSelect = root.querySelector('#mov-produit');
  const movStockInfo = root.querySelector('#mov-stock-info');
  const movQty = root.querySelector('#mov-quantite');
  const movPrix = root.querySelector('#mov-prix');

  function updateMovementConstraints() {
    const products = getProducts();
    const selected = products.find((p) => p.id === movSelect.value);
    const type = movForm.querySelector('input[name="type"]:checked')?.value || 'entree';

    if (!selected) {
      movStockInfo.textContent = '';
      movQty.removeAttribute('max');
      return;
    }

    movStockInfo.textContent = `Stock actuel disponible : ${formatNumber(selected.quantite_restante)} ${selected.unite}`;
    if (type === 'sortie') {
      movQty.max = String(Math.max(0, selected.quantite_restante));
    } else {
      movQty.removeAttribute('max');
    }
    movQty.setCustomValidity('');
    if (type === 'sortie' && Number(movQty.value) > selected.quantite_restante) {
      movQty.setCustomValidity(
        `Maximum disponible : ${formatNumber(selected.quantite_restante)} ${selected.unite}`
      );
    }
  }

  movSelect.addEventListener('change', () => {
    const selected = getProducts().find((p) => p.id === movSelect.value);
    if (selected) {
      movPrix.value = selected.prix_unitaire;
    }
    updateMovementConstraints();
  });

  movForm.querySelectorAll('input[name="type"]').forEach((r) => {
    r.addEventListener('change', updateMovementConstraints);
  });
  movQty.addEventListener('input', updateMovementConstraints);

  function openMovementModal({ produitId = '', type = 'entree' } = {}) {
    const products = getProducts();
    if (products.length === 0) {
      openProductModal(null);
      return false;
    }

    movError.hidden = true;
    movForm.reset();
    movSelect.innerHTML = products
      .map(
        (p) =>
          `<option value="${escapeHtml(p.id)}">${escapeHtml(p.nom)} (${formatNumber(p.quantite_restante)} ${escapeHtml(p.unite)})</option>`
      )
      .join('');

    const targetId = produitId || products[0].id;
    movSelect.value = targetId;
    const selected = products.find((p) => p.id === targetId) || products[0];
    movPrix.value = selected?.prix_unitaire ?? 0;
    const symbol = getCurrencySymbol(getCurrency?.() || 'EUR');
    const movPrixLabel = root.querySelector('#mov-prix-label');
    if (movPrixLabel) movPrixLabel.textContent = `Prix unitaire (${symbol})`;
    root.querySelector('#mov-date').value = toLocalDateInputValue();
    root.querySelector('#mov-quantite').value = '1';

    const radio = movForm.querySelector(`input[name="type"][value="${type === 'sortie' ? 'sortie' : 'entree'}"]`);
    if (radio) radio.checked = true;

    updateMovementConstraints();
    movementDialog.showModal();
    return true;
  }

  movForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    movError.hidden = true;
    updateMovementConstraints();
    if (!movForm.reportValidity()) return;

    const fd = new FormData(movForm);
    const submitBtn = root.querySelector('#mov-submit-btn');
    submitBtn.disabled = true;
    try {
      const selected = getProducts().find((p) => p.id === fd.get('produit_id'));
      const available = selected ? selected.quantite_restante : 0;
      await onSaveMovement(
        {
          produit_id: fd.get('produit_id'),
          type: fd.get('type'),
          quantite: fd.get('quantite'),
          prix_unitaire: fd.get('prix_unitaire'),
          date_mouvement: `${fd.get('date_mouvement')}T12:00:00`,
          note: fd.get('note') || '',
        },
        available
      );
      movementDialog.close('saved');
    } catch (err) {
      movError.textContent = err.message;
      movError.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  });

  function openConfirmDialog(message) {
    return new Promise((resolve) => {
      root.querySelector('#confirm-dialog-message').textContent = message;
      const onClose = () => {
        confirmDialog.removeEventListener('close', onClose);
        resolve(confirmDialog.returnValue === 'confirm');
      };
      confirmDialog.addEventListener('close', onClose);
      confirmDialog.showModal();
    });
  }

  return {
    openProductModal,
    openMovementModal,
    openConfirmDialog,
    iosDialog,
  };
}
