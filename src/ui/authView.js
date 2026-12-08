import { ICONS } from './icons.js';
import { escapeHtml } from '../lib/format.js';
import { setupFormValidation, setupPasswordToggles } from './dialogs.js';

export function renderAuthScreen(container, { mode = 'login', message = null, error = null, configured = true, handlers }) {
  if (!configured) {
    container.innerHTML = `
      <main class="auth-page">
        <section class="auth-card" aria-labelledby="setup-title">
          <div class="auth-brand">${ICONS.logo}<span>StockFlow</span></div>
          <h1 id="setup-title" style="margin-top:0;font-size:1.35rem;">Configuration Supabase requise</h1>
          <div class="form-alert error">
            Les variables d'environnement <code>VITE_SUPABASE_URL</code> et <code>VITE_SUPABASE_ANON_KEY</code> ne sont pas encore configurées.
          </div>
          <p style="color:var(--text-muted);font-size:0.95rem;">
            Copiez le fichier <code>.env.example</code> vers <code>.env</code> à la racine du projet, renseignez vos clés depuis votre projet Supabase puis redémarrez l'application.
          </p>
        </section>
      </main>
    `;
    return;
  }

  const isRecovery = mode === 'recovery';
  const isReset = mode === 'reset';
  const isSignup = mode === 'signup';

  container.innerHTML = `
    <main class="auth-page">
      <section class="auth-card" aria-labelledby="auth-title">
        <div class="auth-brand">
          ${ICONS.logo}
          <span>StockFlow</span>
        </div>

        ${
          !isReset && !isRecovery
            ? `
          <div class="auth-tabs" role="tablist" aria-label="Mode d'authentification">
            <button type="button" class="auth-tab" role="tab" aria-selected="${!isSignup}" data-auth-mode="login">Connexion</button>
            <button type="button" class="auth-tab" role="tab" aria-selected="${isSignup}" data-auth-mode="signup">Inscription</button>
          </div>
        `
            : ''
        }

        <h1 id="auth-title" style="margin:0 0 0.4rem;font-size:1.35rem;">
          ${
            isRecovery
              ? 'Définir un nouveau mot de passe'
              : isReset
                ? 'Mot de passe oublié'
                : isSignup
                  ? 'Créer votre espace de stock'
                  : 'Accéder à votre stock'
          }
        </h1>
        <p style="margin:0 0 1.25rem;color:var(--text-muted);font-size:0.92rem;">
          ${
            isRecovery
              ? 'Choisissez un nouveau mot de passe sécurisé pour votre compte.'
              : isReset
                ? 'Recevez un lien de réinitialisation par email.'
                : isSignup
                  ? 'Vos données sont sauvegardées et synchronisées entre votre téléphone et votre ordinateur.'
                  : 'Connectez-vous pour retrouver vos produits et mouvements synchronisés.'
          }
        </p>

        ${error ? `<div class="form-alert error" role="alert">${escapeHtml(error)}</div>` : ''}
        ${message ? `<div class="form-alert success" role="status">${escapeHtml(message)}</div>` : ''}

        ${
          isRecovery
            ? `
          <form id="auth-recovery-form" novalidate>
            <div class="field">
              <label for="recovery-password">Nouveau mot de passe *</label>
              <span id="rec-pw-hint" class="hint">Au moins 6 caractères.</span>
              <div class="password-wrap">
                <input
                  id="recovery-password"
                  name="password"
                  type="password"
                  autocomplete="new-password"
                  minlength="6"
                  required
                  aria-describedby="rec-pw-hint"
                  data-error="rec-pw-err"
                />
                <button type="button" class="password-toggle" data-toggle-password="recovery-password" aria-pressed="false" aria-label="Afficher le mot de passe">
                  ${ICONS.eye}
                </button>
              </div>
              <div id="rec-pw-err" class="error-msg">Veuillez saisir au moins 6 caractères.</div>
            </div>
            <button type="submit" class="btn btn-primary" style="width:100%;">Enregistrer le mot de passe</button>
          </form>
        `
            : isReset
              ? `
          <form id="auth-reset-form" novalidate>
            <div class="field">
              <label for="reset-email">Adresse email *</label>
              <input
                id="reset-email"
                name="email"
                type="email"
                autocomplete="username"
                spellcheck="false"
                required
                data-error="reset-email-err"
              />
              <div id="reset-email-err" class="error-msg">Saisissez une adresse email valide.</div>
            </div>
            <button type="submit" class="btn btn-primary" style="width:100%;">Envoyer le lien par email</button>
          </form>
          <div style="margin-top:1rem;text-align:center;">
            <button type="button" class="link-btn" data-auth-mode="login">Retour à la connexion</button>
          </div>
        `
              : `
          <form id="auth-main-form" novalidate>
            ${
              isSignup
                ? `
              <div class="field">
                <label for="auth-fullname">Nom ou entreprise</label>
                <input id="auth-fullname" name="fullName" type="text" autocomplete="name" placeholder="Ex. Boutique Martin" />
              </div>
            `
                : ''
            }
            <div class="field">
              <label for="auth-email">Adresse email *</label>
              <input
                id="auth-email"
                name="email"
                type="email"
                autocomplete="username"
                spellcheck="false"
                required
                enterkeyhint="next"
                data-error="auth-email-err"
              />
              <div id="auth-email-err" class="error-msg">Veuillez saisir une adresse email valide.</div>
            </div>

            <div class="field">
              <label for="auth-password">Mot de passe *</label>
              ${isSignup ? `<span id="auth-pw-hint" class="hint">Au moins 6 caractères.</span>` : ''}
              <div class="password-wrap">
                <input
                  id="auth-password"
                  name="password"
                  type="password"
                  autocomplete="${isSignup ? 'new-password' : 'current-password'}"
                  minlength="6"
                  required
                  enterkeyhint="done"
                  ${isSignup ? 'aria-describedby="auth-pw-hint"' : ''}
                  data-error="auth-pw-err"
                />
                <button type="button" class="password-toggle" data-toggle-password="auth-password" aria-pressed="false" aria-label="Afficher le mot de passe">
                  ${ICONS.eye}
                </button>
              </div>
              <div id="auth-pw-err" class="error-msg">Le mot de passe doit contenir au moins 6 caractères.</div>
            </div>

            <button type="submit" class="btn btn-primary" style="width:100%;">
              ${isSignup ? 'Créer mon compte' : 'Se connecter'}
            </button>
          </form>

          ${
            !isSignup
              ? `
            <div style="margin-top:1rem;text-align:center;">
              <button type="button" class="link-btn" data-auth-mode="reset">Mot de passe oublié ?</button>
            </div>
          `
              : ''
          }
        `
        }
      </section>
    </main>
  `;

  setupFormValidation(container);
  setupPasswordToggles(container, ICONS);

  container.querySelectorAll('[data-auth-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      handlers.onModeChange(btn.getAttribute('data-auth-mode'));
    });
  });

  const mainForm = container.querySelector('#auth-main-form');
  if (mainForm) {
    mainForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!mainForm.reportValidity()) return;
      const fd = new FormData(mainForm);
      const submitBtn = mainForm.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      await handlers.onSubmitMain({
        mode: isSignup ? 'signup' : 'login',
        email: fd.get('email'),
        password: fd.get('password'),
        fullName: fd.get('fullName') || '',
      });
      submitBtn.disabled = false;
    });
  }

  const resetForm = container.querySelector('#auth-reset-form');
  if (resetForm) {
    resetForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!resetForm.reportValidity()) return;
      const fd = new FormData(resetForm);
      const submitBtn = resetForm.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      await handlers.onSubmitReset(fd.get('email'));
      submitBtn.disabled = false;
    });
  }

  const recForm = container.querySelector('#auth-recovery-form');
  if (recForm) {
    recForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!recForm.reportValidity()) return;
      const fd = new FormData(recForm);
      const submitBtn = recForm.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      await handlers.onSubmitRecovery(fd.get('password'));
      submitBtn.disabled = false;
    });
  }
}
