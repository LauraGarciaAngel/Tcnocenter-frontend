// ============================================================================
// perfil.js — Gestión de Perfil de Usuario y Cierre de Sesión (tcnocenter)
// ============================================================================

import TcnoAuth from './auth.js';

const LOGIN_REDIRECT_URL = './index.html?auth=login&reason=perfil';
const LOGOUT_REDIRECT_URL = './index.html';

let initialSnapshot = null;

/**
 * Lee las referencias del DOM necesarias para la vista de perfil.
 */
function getElements() {
  return {
    loadingCard: document.querySelector('[data-profile-loading]'),
    loadErrorCard: document.querySelector('[data-profile-load-error]'),
    loadErrorMessage: document.querySelector('[data-profile-load-error-message]'),
    retryButton: document.querySelector('[data-profile-retry]'),
    contentGrid: document.querySelector('[data-profile-content]'),
    avatar: document.querySelector('[data-profile-avatar]'),
    summaryName: document.querySelector('[data-profile-summary-name]'),
    summaryEmail: document.querySelector('[data-profile-summary-email]'),
    roleBadge: document.querySelector('[data-profile-role-badge]'),
    statusBadge: document.querySelector('[data-profile-status-badge]'),
    metaRole: document.querySelector('[data-profile-meta-role]'),
    metaCreated: document.querySelector('[data-profile-meta-created]'),
    metaStatus: document.querySelector('[data-profile-meta-status]'),
    adminLink: document.querySelector('[data-profile-admin-link]'),
    logoutButton: document.querySelector('[data-profile-logout]'),
    alertBox: document.querySelector('[data-profile-alert]'),
    form: document.querySelector('[data-profile-form]'),
    nameInput: document.getElementById('profile-name'),
    emailInput: document.getElementById('profile-email'),
    phoneInput: document.getElementById('profile-phone'),
    resetButton: document.querySelector('[data-profile-reset]'),
    submitButton: document.querySelector('[data-profile-submit]'),
    submitLabel: document.querySelector('[data-profile-submit-label]')
  };
}

function setViewState(els, state) {
  if (els.loadingCard) els.loadingCard.hidden = state !== 'loading';
  if (els.loadErrorCard) els.loadErrorCard.hidden = state !== 'error';
  if (els.contentGrid) els.contentGrid.hidden = state !== 'ready';
}

function showAlert(els, type, message) {
  if (!els.alertBox) return;
  if (!message) {
    els.alertBox.hidden = true;
    els.alertBox.textContent = '';
    els.alertBox.className = 'profile-alert';
    return;
  }
  els.alertBox.hidden = false;
  els.alertBox.textContent = message;
  els.alertBox.className = `profile-alert ${type === 'success' ? 'is-success' : 'is-error'}`;
}

function renderFieldErrors(form, fieldErrors = {}) {
  if (!form) return;
  form.querySelectorAll('[data-error-for]').forEach((el) => {
    const field = el.dataset.errorFor;
    el.textContent = fieldErrors[field] || '';
  });
}

function readFormValues(els) {
  return {
    nombreCompleto: String(els.nameInput?.value || '').trim(),
    correoElectronico: TcnoAuth.normalizeEmail(els.emailInput?.value),
    telefono: String(els.phoneInput?.value || '').trim()
  };
}

function hasUnsavedChanges(els) {
  if (!initialSnapshot) return false;
  const current = readFormValues(els);
  return (
    current.nombreCompleto !== initialSnapshot.nombreCompleto ||
    current.correoElectronico !== initialSnapshot.correoElectronico ||
    current.telefono !== initialSnapshot.telefono
  );
}

function syncActionButtons(els, isSaving = false) {
  const dirty = hasUnsavedChanges(els);
  if (els.resetButton) {
    els.resetButton.disabled = isSaving || !dirty;
  }
  if (els.submitButton) {
    els.submitButton.disabled = isSaving || !dirty;
  }
  if (els.submitLabel) {
    els.submitLabel.textContent = isSaving ? 'Guardando...' : 'Guardar cambios';
  }
}

function populateProfileView(els, user) {
  if (!user) return;
  const isAdmin = user.rol === 'admin';
  const roleDisplay = isAdmin ? 'Administrador' : 'Cliente';
  const statusDisplay = user.estado !== false ? 'Activa' : 'Inactiva';

  if (els.avatar) els.avatar.textContent = TcnoAuth.getUserInitials(user.nombreCompleto);
  if (els.summaryName) els.summaryName.textContent = user.nombreCompleto;
  if (els.summaryEmail) els.summaryEmail.textContent = user.correoElectronico;

  if (els.roleBadge) {
    els.roleBadge.textContent = roleDisplay;
    els.roleBadge.classList.toggle('is-admin', isAdmin);
  }
  if (els.statusBadge) {
    els.statusBadge.textContent = statusDisplay;
  }

  if (els.metaRole) els.metaRole.textContent = user.rol;
  if (els.metaCreated) els.metaCreated.textContent = TcnoAuth.formatRegistrationDate(user.creadoEn);
  if (els.metaStatus) els.metaStatus.textContent = statusDisplay;
  if (els.adminLink) els.adminLink.hidden = !isAdmin;

  initialSnapshot = {
    nombreCompleto: user.nombreCompleto || '',
    correoElectronico: user.correoElectronico || '',
    telefono: user.telefono || ''
  };

  if (els.nameInput) els.nameInput.value = initialSnapshot.nombreCompleto;
  if (els.emailInput) els.emailInput.value = initialSnapshot.correoElectronico;
  if (els.phoneInput) els.phoneInput.value = initialSnapshot.telefono;

  syncActionButtons(els, false);
}

async function loadProfile(els) {
  setViewState(els, 'loading');
  showAlert(els, null, '');
  renderFieldErrors(els.form, {});

  try {
    const user = await TcnoAuth.fetchProfile();
    populateProfileView(els, user);
    setViewState(els, 'ready');
    if (typeof lucide !== 'undefined' && lucide.createIcons) {
      lucide.createIcons();
    }
  } catch (error) {
    if (error.code === 'SESION_EXPIRADA' || error.status === 401) {
      TcnoAuth.requireAuth({ redirectTo: LOGIN_REDIRECT_URL });
      return;
    }

    if (els.loadErrorMessage) {
      els.loadErrorMessage.textContent = error.message || 'No pudimos obtener tus datos de perfil.';
    }
    setViewState(els, 'error');
  }
}

async function confirmAndLogout(els) {
  const trigger = els.logoutButton;
  if (trigger) trigger.disabled = true;

  try {
    const confirmed = typeof window.TcnoConfirm === 'function'
      ? await window.TcnoConfirm({
          title: 'Cerrar sesión',
          message: '¿Seguro que quieres cerrar sesión? Tu carrito se reiniciará a estado de invitado.',
          confirmLabel: 'Sí, cerrar sesión'
        })
      : window.confirm('¿Seguro que quieres cerrar sesión?');

    if (!confirmed) return;

    await TcnoAuth.logout({ redirectTo: LOGOUT_REDIRECT_URL });
  } finally {
    if (trigger) trigger.disabled = false;
  }
}

function initProfilePage() {
  // Protección inmediata de ruta antes de mostrar o consultar datos privados.
  if (!TcnoAuth.requireAuth({ redirectTo: LOGIN_REDIRECT_URL })) {
    return;
  }

  const els = getElements();
  if (!els.form) return;

  // Normalizar el correo en minúsculas al salir del campo.
  els.emailInput?.addEventListener('blur', () => {
    els.emailInput.value = TcnoAuth.normalizeEmail(els.emailInput.value);
    syncActionButtons(els, false);
  });

  [els.nameInput, els.emailInput, els.phoneInput].forEach((input) => {
    input?.addEventListener('input', () => {
      showAlert(els, null, '');
      renderFieldErrors(els.form, { [input.name]: '' });
      syncActionButtons(els, false);
    });
  });

  els.resetButton?.addEventListener('click', () => {
    if (!initialSnapshot) return;
    if (els.nameInput) els.nameInput.value = initialSnapshot.nombreCompleto;
    if (els.emailInput) els.emailInput.value = initialSnapshot.correoElectronico;
    if (els.phoneInput) els.phoneInput.value = initialSnapshot.telefono;
    renderFieldErrors(els.form, {});
    showAlert(els, null, '');
    syncActionButtons(els, false);
  });

  els.form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const payload = readFormValues(els);
    if (els.emailInput) els.emailInput.value = payload.correoElectronico;

    const clientErrors = TcnoAuth.validateProfilePayload(payload);
    renderFieldErrors(els.form, clientErrors);
    if (Object.keys(clientErrors).length > 0) {
      showAlert(els, 'error', 'Revisa los campos señalados antes de guardar.');
      return;
    }

    syncActionButtons(els, true);
    showAlert(els, null, '');

    try {
      const updatedUser = await TcnoAuth.updateProfile(payload);
      populateProfileView(els, updatedUser);
      renderFieldErrors(els.form, {});
      showAlert(els, 'success', 'Tus datos personales se actualizaron correctamente.');
    } catch (error) {
      if (error.code === 'SESION_EXPIRADA' || error.status === 401) {
        TcnoAuth.requireAuth({ redirectTo: LOGIN_REDIRECT_URL });
        return;
      }
      renderFieldErrors(els.form, error.fieldErrors || {});
      showAlert(els, 'error', error.message || 'No se pudieron guardar los cambios.');
      syncActionButtons(els, false);
    }
  });

  els.retryButton?.addEventListener('click', () => {
    void loadProfile(els);
  });

  els.logoutButton?.addEventListener('click', () => {
    void confirmAndLogout(els);
  });

  // Si la sesión se cierra desde otra pestaña o desde el navbar, redirigir al inicio.
  window.addEventListener('tcno:auth-changed', (event) => {
    if (!event.detail?.user) {
      window.location.replace(LOGOUT_REDIRECT_URL);
    }
  });

  window.addEventListener('storage', (event) => {
    if ((event.key === 'tcno_auth_token' || event.key === 'tcnoCurrentUser') && !TcnoAuth.isAuthenticated()) {
      window.location.replace(LOGOUT_REDIRECT_URL);
    }
  });

  void loadProfile(els);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initProfilePage);
} else {
  initProfilePage();
}
