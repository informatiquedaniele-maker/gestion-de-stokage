/**
 * Active le repli light-dismiss sur les navigateurs ne supportant pas encore closedby="any" (ex: Safari),
 * et réinitialise dialog.returnValue à la fermeture.
 */
export function enhanceDialog(dialog) {
  if (!dialog) return;

  if (!('closedBy' in HTMLDialogElement.prototype) && dialog.getAttribute('closedby') === 'any') {
    const outside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = outside(e);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e)) {
        dialog.close('');
      }
    });
  }

  dialog.addEventListener('close', () => {
    dialog.returnValue = '';
  });
}

/**
 * Synchronise aria-invalid et les messages d'erreur sur les champs du formulaire
 * après interaction (:user-invalid).
 */
export function setupFormValidation(root = document) {
  const supportsUserInvalid = (() => {
    try {
      return typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('selector(:user-invalid)');
    } catch {
      return false;
    }
  })();

  const isFieldUserInvalid = (el) => {
    if (el.classList.contains('user-invalid-fallback')) return true;
    if (!supportsUserInvalid) return false;
    try {
      return el.matches(':user-invalid');
    } catch {
      return false;
    }
  };

  const syncAria = (el) => {
    if (!el?.matches?.('input, select, textarea')) return;
    const invalid = isFieldUserInvalid(el);
    el.setAttribute('aria-invalid', invalid ? 'true' : 'false');
    const errorId = el.dataset.error;
    if (!errorId) return;
    const ids = (el.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errorId);
    if (invalid) ids.push(errorId);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  };

  root.querySelectorAll('input, select, textarea').forEach(syncAria);

  root.addEventListener(
    'blur',
    (e) => {
      if (!supportsUserInvalid && e.target?.checkValidity) {
        e.target.classList.toggle('user-invalid-fallback', !e.target.validity.valid);
      }
      syncAria(e.target);
    },
    true
  );
  root.addEventListener('input', (e) => {
    if (!supportsUserInvalid && e.target?.classList?.contains('user-invalid-fallback') && e.target.validity.valid) {
      e.target.classList.remove('user-invalid-fallback');
    }
    if (e.target.hasAttribute?.('aria-invalid')) syncAria(e.target);
  });
  root.addEventListener(
    'change',
    (e) => {
      if (!supportsUserInvalid && e.target?.checkValidity) {
        e.target.classList.toggle('user-invalid-fallback', !e.target.validity.valid);
      }
      syncAria(e.target);
    },
    true
  );
  root.addEventListener(
    'invalid',
    (e) => {
      if (!supportsUserInvalid) {
        e.target.classList.add('user-invalid-fallback');
      }
      syncAria(e.target);
    },
    true
  );
}

/**
 * Active les boutons Afficher / Masquer le mot de passe avec aria-pressed.
 */
export function setupPasswordToggles(root = document, icons) {
  root.querySelectorAll('[data-toggle-password]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-toggle-password');
      const input = root.querySelector(`#${targetId}`);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.setAttribute('aria-pressed', show ? 'true' : 'false');
      btn.setAttribute('aria-label', show ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
      btn.innerHTML = show ? icons.eyeOff : icons.eye;
    });
  });
}
