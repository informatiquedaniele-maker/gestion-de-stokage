import { escapeHtml, formatDateTime } from '../lib/format.js';
import { isAdminEmail } from '../services/access.js';

function renderStatusBadge(statut) {
  if (statut === 'accepte') {
    return '<span class="badge badge-success">Accepté</span>';
  }
  if (statut === 'refuse') {
    return '<span class="badge badge-danger">Refusé</span>';
  }
  return '<span class="badge badge-neutral">En attente</span>';
}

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
  const allUsers = state.allUsers || [];
  const currentUserId = state.user?.id || '';

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Administration</h1>
        <p>${requests.length} demande(s) en attente — ${allUsers.length} utilisateur(s) au total.</p>
      </div>
    </div>

    <section class="card" style="margin-bottom:1.25rem;">
      <div class="card-header">
        <div>
          <h2 class="card-title">Demandes d'accès en attente</h2>
          <p class="card-subtitle">Validez ou refusez les nouvelles inscriptions.</p>
        </div>
      </div>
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

    <section class="card" aria-labelledby="admin-users-title">
      <div class="card-header">
        <div>
          <h2 id="admin-users-title" class="card-title">Utilisateurs</h2>
          <p class="card-subtitle">Gérez l'accès à l'application et le partage de votre stock.</p>
        </div>
      </div>
      ${
        allUsers.length === 0
          ? `<div class="empty-state">
              <p>Aucun utilisateur enregistré.</p>
            </div>`
          : `<div tabindex="0" role="region" aria-label="Liste de tous les utilisateurs" class="table-wrapper responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>Statut</th>
                    <th>Date d'inscription</th>
                    <th>Accès à mon stock</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${allUsers
                    .map((u) => {
                      const targetIsAdmin = u.role === 'administrateur' || isAdminEmail(u.email);
                      const isSelf = u.user_id === currentUserId;
                      const protectedUser = targetIsAdmin || isSelf;
                      const shareLevel = u.niveau_acces_stock || 'aucun';

                      return `
                        <tr>
                          <th>
                            <div>${escapeHtml(u.email)}</div>
                            ${
                              targetIsAdmin
                                ? '<span class="badge badge-neutral" style="margin-top:0.25rem;">Administrateur</span>'
                                : ''
                            }
                          </th>
                          <td data-label="Statut">${renderStatusBadge(u.statut)}</td>
                          <td data-label="Date d'inscription">${escapeHtml(formatDateTime(u.date_inscription || u.date_demande))}</td>
                          <td data-label="Accès à mon stock">
                            ${
                              !protectedUser && u.statut === 'accepte'
                                ? `<select
                                    aria-label="Accès à mon stock pour ${escapeHtml(u.email)}"
                                    data-share-select="${escapeHtml(u.user_id)}"
                                    style="min-width:190px;"
                                  >
                                    <option value="aucun" ${shareLevel === 'aucun' ? 'selected' : ''}>Aucun accès</option>
                                    <option value="lecture_seule" ${shareLevel === 'lecture_seule' ? 'selected' : ''}>Lecture seule</option>
                                    <option value="lecture_modification" ${shareLevel === 'lecture_modification' ? 'selected' : ''}>Lecture et modification</option>
                                  </select>`
                                : '<span style="color:var(--text-muted);">—</span>'
                            }
                          </td>
                          <td data-label="Actions">
                            <div class="row-actions">
                              ${
                                protectedUser
                                  ? '<span class="badge badge-neutral">Protégé</span>'
                                  : u.statut === 'accepte'
                                    ? `<button type="button" class="btn btn-danger-soft btn-sm" data-revoke-user="${escapeHtml(u.user_id)}">
                                        Retirer l'accès
                                      </button>`
                                    : u.statut === 'refuse'
                                      ? `<button type="button" class="btn btn-success btn-sm" data-accept-user="${escapeHtml(u.user_id)}">
                                          Accepter
                                        </button>`
                                      : `<button type="button" class="btn btn-success btn-sm" data-accept-user="${escapeHtml(u.user_id)}">
                                          Accepter
                                        </button>
                                        <button type="button" class="btn btn-danger-soft btn-sm" data-refuse-user="${escapeHtml(u.user_id)}">
                                          Refuser
                                        </button>`
                              }
                            </div>
                          </td>
                        </tr>
                      `;
                    })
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

  container.querySelectorAll('[data-refuse-user], [data-revoke-user]').forEach((btn) => {
    btn.addEventListener('click', () => {
      btn.disabled = true;
      const uid = btn.getAttribute('data-refuse-user') || btn.getAttribute('data-revoke-user');
      handlers.onDecide(uid, 'refuse');
    });
  });

  container.querySelectorAll('[data-share-select]').forEach((sel) => {
    sel.addEventListener('change', (e) => {
      const uid = sel.getAttribute('data-share-select');
      sel.disabled = true;
      handlers.onChangeShareLevel?.(uid, e.target.value);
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
