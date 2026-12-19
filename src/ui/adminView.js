import { escapeHtml, formatDateTime } from '../lib/format.js';

export function renderAdminView(container, state, handlers) {
  if (!state.isAdmin) {
    container.innerHTML = `
      <section class="card">
        <div class="form-alert error" role="alert">
          Accès refusé : cette section est réservée aux administrateurs.
        </div>
      </section>
    `;
    return;
  }

  const requests = state.pendingAccessRequests || [];

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Administration</h1>
        <p>${requests.length} demande(s) d'accès en attente de validation.</p>
      </div>
    </div>

    <section class="card">
      ${
        state.adminError
          ? `<div class="form-alert error" role="alert">${escapeHtml(state.adminError)}</div>`
          : ''
      }
      ${
        requests.length === 0
          ? `<div class="empty-state">
              <p>Aucune demande d'accès en attente.</p>
            </div>`
          : `<div tabindex="0" role="region" aria-label="Demandes d'accès en attente" class="table-wrapper responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>Date de la demande</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${requests
                    .map(
                      (req) => `
                      <tr>
                        <th>${escapeHtml(req.email)}</th>
                        <td data-label="Date de la demande">${escapeHtml(formatDateTime(req.date_demande))}</td>
                        <td data-label="Actions">
                          <div class="row-actions">
                            <button type="button" class="btn btn-success btn-sm" data-accept-user="${escapeHtml(req.user_id)}">
                              Accepter
                            </button>
                            <button type="button" class="btn btn-danger-soft btn-sm" data-refuse-user="${escapeHtml(req.user_id)}">
                              Refuser
                            </button>
                          </div>
                        </td>
                      </tr>
                    `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
      }
    </section>
  `;

  container.querySelectorAll('[data-accept-user]').forEach((btn) => {
    btn.addEventListener('click', () => {
      btn.disabled = true;
      handlers.onDecide(btn.getAttribute('data-accept-user'), 'accepte');
    });
  });

  container.querySelectorAll('[data-refuse-user]').forEach((btn) => {
    btn.addEventListener('click', () => {
      btn.disabled = true;
      handlers.onDecide(btn.getAttribute('data-refuse-user'), 'refuse');
    });
  });
}

export function renderAccessBlockedScreen(container, { statut, email, onRefresh, onLogout }) {
  const isRefused = statut === 'refuse';

  container.innerHTML = `
    <main class="auth-page">
      <section class="auth-card" aria-labelledby="access-status-title">
        <h1 id="access-status-title" style="margin:0 0 0.75rem;font-size:1.35rem;">
          ${isRefused ? 'Accès refusé' : 'Validation en attente'}
        </h1>
        <div class="form-alert ${isRefused ? 'error' : 'success'}" role="status">
          ${
            isRefused
              ? "Votre demande d'accès a été refusée par un administrateur."
              : 'Votre demande est en attente de validation par un administrateur.'
          }
        </div>
        <p style="margin:0 0 1.25rem;color:var(--text-muted);font-size:0.92rem;">
          Compte connecté : <strong>${escapeHtml(email || '')}</strong>
        </p>
        <div style="display:flex;flex-wrap:wrap;gap:0.65rem;">
          ${
            !isRefused
              ? `<button type="button" class="btn btn-primary" id="access-refresh-btn" style="flex:1;">Actualiser</button>`
              : ''
          }
          <button type="button" class="btn btn-secondary" id="access-logout-btn" style="flex:1;">Déconnexion</button>
        </div>
      </section>
    </main>
  `;

  container.querySelector('#access-refresh-btn')?.addEventListener('click', () => onRefresh?.());
  container.querySelector('#access-logout-btn')?.addEventListener('click', () => onLogout?.());
}
