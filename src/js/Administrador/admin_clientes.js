// ============================================================================
// admin_clientes.js — Gestión de clientes y usuarios en Panel Admin
// ============================================================================

import TcnoAuth, { LOGOUT_NOTICE_KEY } from '../auth.js';

const LOGIN_ADMIN_URL = '../index.html?auth=login&reason=admin';
const PUBLIC_HOME_URL = '../index.html';
const PAGE_SIZE = 10;

const state = {
  page: 0,
  size: PAGE_SIZE,
  q: '',
  rol: '',
  estado: '',
  users: [],
  totalElements: 0,
  totalPages: 0,
  editingUser: null,
  detailUser: null,
  pendingStatusChange: null,
  isSaving: false
};

function getElements() {
  return {
    btnRefresh: document.getElementById('btnRefresh'),
    btnAdd: document.getElementById('btnAdd'),
    kpiTotal: document.getElementById('kpiTotal'),
    kpiAdmins: document.getElementById('kpiAdmins'),
    kpiActive: document.getElementById('kpiActive'),
    kpiActiveRing: document.getElementById('kpiActiveRing'),
    kpiActivePct: document.getElementById('kpiActivePct'),
    kpiClients: document.getElementById('kpiClients'),
    kpiClientsPct: document.getElementById('kpiClientsPct'),
    kpiInactive: document.getElementById('kpiInactive'),
    kpiInactivePct: document.getElementById('kpiInactivePct'),
    fSearch: document.getElementById('fSearch'),
    fRol: document.getElementById('fRol'),
    fStatus: document.getElementById('fStatus'),
    btnClear: document.getElementById('btnClear'),
    clientsAlert: document.getElementById('clientsAlert'),
    tbody: document.getElementById('tbody'),
    counter: document.getElementById('counter'),
    pager: document.getElementById('pager'),
    drawer: document.getElementById('drawer'),
    scrim: document.getElementById('scrim'),
    drawerTitle: document.getElementById('drawerTitle'),
    drawerSub: document.getElementById('drawerSub'),
    drawerAlert: document.getElementById('drawerAlert'),
    userForm: document.getElementById('userForm'),
    uName: document.getElementById('uName'),
    uEmail: document.getElementById('uEmail'),
    uPhone: document.getElementById('uPhone'),
    passwordField: document.getElementById('passwordField'),
    uPassword: document.getElementById('uPassword'),
    togglePassword: document.getElementById('togglePassword'),
    uRol: document.getElementById('uRol'),
    uActive: document.getElementById('uActive'),
    stateTxt: document.getElementById('stateTxt'),
    selfProtectNote: document.getElementById('selfProtectNote'),
    btnSave: document.getElementById('btnSave'),
    detailDialog: document.getElementById('userDetailDialog'),
    detailTitle: document.getElementById('detailDialogTitle'),
    detailId: document.getElementById('detailId'),
    detailEmail: document.getElementById('detailEmail'),
    detailPhone: document.getElementById('detailPhone'),
    detailRol: document.getElementById('detailRol'),
    detailStatus: document.getElementById('detailStatus'),
    detailCreated: document.getElementById('detailCreated'),
    btnDetailEdit: document.getElementById('btnDetailEdit'),
    confirmDialog: document.getElementById('confirmDialog'),
    confirmTitle: document.getElementById('confirmTitle'),
    confirmMsg: document.getElementById('confirmMsg'),
    confirmCancel: document.getElementById('confirmCancel'),
    confirmOk: document.getElementById('confirmOk')
  };
}

function ensureAdminAccess() {
  if (!TcnoAuth.isAuthenticated()) {
    try {
      sessionStorage.setItem('tcno_auth_redirect', window.location.pathname + window.location.search);
    } catch {
      // Continuar con redirección
    }
    window.location.replace(LOGIN_ADMIN_URL);
    return null;
  }

  const user = TcnoAuth.getCurrentUser();
  if (!user || user.rol !== 'admin') {
    try {
      sessionStorage.setItem(LOGOUT_NOTICE_KEY, 'Acceso restringido: esta sección es exclusiva para administradores.');
    } catch {
      // Continuar con redirección
    }
    window.location.replace(PUBLIC_HOME_URL);
    return null;
  }

  return user;
}

async function adminApi(path, { method = 'GET', body } = {}) {
  const token = TcnoAuth.getToken();
  if (!token) {
    window.location.replace(LOGIN_ADMIN_URL);
    throw new Error('Sesión expirada.');
  }

  const headers = {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let response;
  try {
    response = await fetch(`${TcnoAuth.getApiBaseUrl()}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
  } catch {
    const netError = new Error('No pudimos conectar con el servidor de tcnocenter.');
    netError.status = 0;
    netError.fieldErrors = {};
    throw netError;
  }

  if (response.status === 204) return null;
  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const parsed = TcnoAuth.parseApiError(payload, response.status);
    if (response.status === 401) {
      TcnoAuth.clearSessionStorage();
      window.location.replace(LOGIN_ADMIN_URL);
    } else if (response.status === 403) {
      window.location.replace(PUBLIC_HOME_URL);
    }
    const err = new Error(parsed.message);
    err.code = parsed.code;
    err.status = parsed.status;
    err.fieldErrors = parsed.fieldErrors;
    throw err;
  }

  return payload;
}

function showAlert(element, type, message) {
  if (!element) return;
  if (!message) {
    element.hidden = true;
    element.textContent = '';
    element.className = 'tca-alert';
    return;
  }
  element.hidden = false;
  element.textContent = message;
  element.className = `tca-alert ${type === 'success' ? 'is-success' : 'is-error'}`;
}

function clearFieldErrors(form) {
  form?.querySelectorAll('[data-error-for]').forEach((el) => {
    el.textContent = '';
  });
}

function renderFieldErrors(form, fieldErrors = {}) {
  clearFieldErrors(form);
  if (!form) return;
  Object.entries(fieldErrors).forEach(([field, msg]) => {
    const el = form.querySelector(`[data-error-for="${field}"]`);
    if (el) el.textContent = msg;
  });
}

function formatDate(isoDate) {
  if (!isoDate) return '—';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('es-CO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }).format(d);
}

function isSelfUser(user) {
  const current = TcnoAuth.getCurrentUser();
  if (!current || !user) return false;
  if (current.id != null && user.id != null) {
    return Number(current.id) === Number(user.id);
  }
  return TcnoAuth.normalizeEmail(current.correoElectronico) === TcnoAuth.normalizeEmail(user.correoElectronico);
}

function renderSummary(els, summary) {
  const total = Number(summary?.totalUsuarios || 0);
  const activos = Number(summary?.usuariosActivos || 0);
  const inactivos = Number(summary?.usuariosInactivos || 0);
  const clientes = Number(summary?.totalClientes || 0);
  const admins = Number(summary?.totalAdministradores || 0);

  const pctActive = total > 0 ? Math.round((activos * 100) / total) : 0;
  const pctClients = total > 0 ? Math.round((clientes * 100) / total) : 0;
  const pctInactive = total > 0 ? Math.round((inactivos * 100) / total) : 0;

  if (els.kpiTotal) els.kpiTotal.textContent = String(total);
  if (els.kpiAdmins) els.kpiAdmins.textContent = `${admins} ${admins === 1 ? 'administrador' : 'administradores'}`;
  if (els.kpiActive) els.kpiActive.textContent = String(activos);
  if (els.kpiActivePct) els.kpiActivePct.textContent = `${pctActive}%`;
  if (els.kpiActiveRing) els.kpiActiveRing.style.setProperty('--p', String(pctActive));
  if (els.kpiClients) els.kpiClients.textContent = String(clientes);
  if (els.kpiClientsPct) els.kpiClientsPct.textContent = `${pctClients}%`;
  if (els.kpiInactive) els.kpiInactive.textContent = String(inactivos);
  if (els.kpiInactivePct) els.kpiInactivePct.textContent = `${pctInactive}%`;
}

function createRoleBadge(rol) {
  const isAdmin = String(rol || '').toLowerCase() === 'admin';
  const badge = document.createElement('span');
  badge.className = `tca-role-badge ${isAdmin ? 'is-admin' : 'is-client'}`;
  badge.textContent = isAdmin ? 'Administrador' : 'Cliente';
  return badge;
}

function createStatusBadge(active) {
  const badge = document.createElement('span');
  badge.className = `tca-role-badge ${active ? 'is-active' : 'is-inactive'}`;
  badge.textContent = active ? 'Activa' : 'Inactiva';
  return badge;
}

function renderTable(els) {
  if (!els.tbody) return;
  els.tbody.replaceChildren();

  if (!state.users.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 6;
    td.className = 'tca-empty-row';
    td.textContent = 'No se encontraron usuarios con los filtros seleccionados.';
    tr.append(td);
    els.tbody.append(tr);
    return;
  }

  state.users.forEach((user) => {
    const self = isSelfUser(user);
    const active = user.estado !== false;
    const isAdmin = String(user.rol || '').toLowerCase() === 'admin';

    const tr = document.createElement('tr');
    tr.dataset.userId = String(user.id);

    // 1. Usuario (nombre + correo)
    const tdUser = document.createElement('td');
    const userCell = document.createElement('div');
    userCell.className = 'tca-user-cell';

    const meta = document.createElement('div');
    meta.className = 'tca-user-meta';

    const nameRow = document.createElement('div');
    nameRow.className = 'tca-user-name-row';
    const nameStrong = document.createElement('strong');
    nameStrong.textContent = user.nombreCompleto;
    nameRow.append(nameStrong);

    if (self) {
      const selfPill = document.createElement('span');
      selfPill.className = 'tca-self-pill';
      selfPill.textContent = 'Tú';
      nameRow.append(selfPill);
    }

    const emailSmall = document.createElement('small');
    emailSmall.textContent = user.correoElectronico;
    meta.append(nameRow, emailSmall);

    userCell.append(meta);
    tdUser.append(userCell);

    // 2. Teléfono
    const tdPhone = document.createElement('td');
    tdPhone.textContent = user.telefono || 'Sin registrar';
    if (!user.telefono) tdPhone.classList.add('text-secondary');

    // 3. Rol
    const tdRol = document.createElement('td');
    tdRol.append(createRoleBadge(user.rol));

    // 4. Registro
    const tdDate = document.createElement('td');
    tdDate.textContent = formatDate(user.creadoEn);

    // 5. Estado (switch interactivo)
    const tdStatus = document.createElement('td');
    tdStatus.className = 'text-center';
    const statusWrap = document.createElement('div');
    statusWrap.className = 'tca-status-cell';

    const switchLabel = document.createElement('label');
    switchLabel.className = 'tca-switch';
    if (self) {
      switchLabel.title = 'No puedes desactivar tu propia cuenta';
    }

    const switchInput = document.createElement('input');
    switchInput.type = 'checkbox';
    switchInput.checked = active;
    switchInput.disabled = self;
    switchInput.setAttribute('role', 'switch');
    switchInput.setAttribute('aria-label', `${active ? 'Desactivar' : 'Activar'} cuenta de ${user.nombreCompleto}`);
    switchInput.dataset.action = 'toggle-status';
    switchInput.dataset.userId = String(user.id);

    const switchTrack = document.createElement('span');
    switchLabel.append(switchInput, switchTrack);

    const statusText = document.createElement('small');
    statusText.className = active ? 'text-success fw-semibold' : 'text-danger fw-semibold';
    statusText.textContent = active ? 'Activo' : 'Inactivo';

    statusWrap.append(switchLabel, statusText);
    tdStatus.append(statusWrap);

    // 6. Acciones
    const tdActions = document.createElement('td');
    tdActions.className = 'text-center';
    const actionsWrap = document.createElement('div');
    actionsWrap.className = 'tca-actions-cell';

    const viewBtn = document.createElement('button');
    viewBtn.type = 'button';
    viewBtn.className = 'tca-icon-btn tca-icon-btn--outline';
    viewBtn.title = 'Ver detalle';
    viewBtn.setAttribute('aria-label', `Ver detalle de ${user.nombreCompleto}`);
    viewBtn.dataset.action = 'view';
    viewBtn.dataset.userId = String(user.id);
    viewBtn.innerHTML = '<i class="bi bi-eye" aria-hidden="true"></i>';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'tca-icon-btn tca-icon-btn--outline';
    editBtn.title = isAdmin ? 'Editar usuario' : 'Editar cliente';
    editBtn.setAttribute('aria-label', `Editar a ${user.nombreCompleto}`);
    editBtn.dataset.action = 'edit';
    editBtn.dataset.userId = String(user.id);
    editBtn.innerHTML = '<i class="bi bi-pencil" aria-hidden="true"></i>';

    actionsWrap.append(viewBtn, editBtn);
    tdActions.append(actionsWrap);

    tr.append(tdUser, tdPhone, tdRol, tdDate, tdStatus, tdActions);
    els.tbody.append(tr);
  });
}

function renderPagination(els) {
  if (els.counter) {
    const from = state.totalElements === 0 ? 0 : state.page * state.size + 1;
    const to = Math.min(state.totalElements, (state.page + 1) * state.size);
    els.counter.textContent = state.totalElements === 0
      ? 'Mostrando 0 de 0 usuarios'
      : `Mostrando ${from}–${to} de ${state.totalElements} ${state.totalElements === 1 ? 'usuario' : 'usuarios'}`;
  }

  if (!els.pager) return;
  els.pager.replaceChildren();

  if (state.totalPages <= 1) return;

  const createPageButton = (label, targetPage, { disabled = false, active = false, ariaLabel } = {}) => {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tca-page ${active ? 'is-active' : ''}`;
    btn.textContent = label;
    btn.disabled = disabled;
    if (ariaLabel) btn.setAttribute('aria-label', ariaLabel);
    if (active) btn.setAttribute('aria-current', 'page');
    btn.addEventListener('click', () => {
      if (!disabled && targetPage !== state.page) {
        state.page = targetPage;
        void loadUsersAndSummary(els);
      }
    });
    li.append(btn);
    return li;
  };

  els.pager.append(
    createPageButton('‹', state.page - 1, {
      disabled: state.page <= 0,
      ariaLabel: 'Página anterior'
    })
  );

  for (let i = 0; i < state.totalPages; i += 1) {
    els.pager.append(
      createPageButton(String(i + 1), i, {
        active: i === state.page,
        ariaLabel: `Página ${i + 1}`
      })
    );
  }

  els.pager.append(
    createPageButton('›', state.page + 1, {
      disabled: state.page >= state.totalPages - 1,
      ariaLabel: 'Página siguiente'
    })
  );
}

function syncClearButton(els) {
  const hasFilters = Boolean(state.q || state.rol || state.estado);
  if (els.btnClear) {
    els.btnClear.disabled = !hasFilters;
  }
}

async function loadUsersAndSummary(els) {
  syncClearButton(els);

  const params = new URLSearchParams({
    page: String(state.page),
    size: String(state.size),
    sort: 'creadoEn,desc'
  });
  if (state.q) params.set('q', state.q);
  if (state.rol) params.set('rol', state.rol);
  if (state.estado) params.set('estado', state.estado);

  try {
    const [pageData, summaryData] = await Promise.all([
      adminApi(`/api/v1/admin/usuarios?${params.toString()}`),
      adminApi('/api/v1/admin/usuarios/resumen')
    ]);

    state.users = Array.isArray(pageData?.content) ? pageData.content : [];
    state.totalElements = Number(pageData?.totalElements || 0);
    state.totalPages = Number(pageData?.totalPages || 0);

    renderSummary(els, summaryData);
    renderTable(els);
    renderPagination(els);
  } catch (error) {
    showAlert(els.clientsAlert, 'error', error.message || 'No se pudieron cargar los usuarios.');
    if (els.tbody && state.users.length === 0) {
      els.tbody.innerHTML = '<tr><td colspan="6" class="tca-empty-row">No se pudo cargar el listado de usuarios.</td></tr>';
    }
  }
}

function syncSwitchLabel(els) {
  if (els.stateTxt && els.uActive) {
    els.stateTxt.textContent = els.uActive.checked ? 'Activa' : 'Inactiva';
  }
}

function openDrawer(els, user = null) {
  state.editingUser = user;
  clearFieldErrors(els.userForm);
  showAlert(els.drawerAlert, null, '');

  const isEdit = Boolean(user);
  const self = isEdit && isSelfUser(user);

  if (els.drawerTitle) {
    els.drawerTitle.textContent = isEdit ? 'Editar usuario' : 'Nuevo usuario';
  }
  if (els.drawerSub) {
    els.drawerSub.textContent = isEdit
      ? `Modifica los datos de ${user.nombreCompleto}.`
      : 'Completa los datos para registrar una cuenta en tcnocenter.';
  }
  if (els.btnSave) {
    els.btnSave.textContent = isEdit ? 'Guardar cambios' : 'Crear usuario';
  }

  if (els.passwordField) {
    els.passwordField.hidden = isEdit;
  }
  if (els.uPassword) {
    els.uPassword.required = !isEdit;
    els.uPassword.value = '';
    els.uPassword.type = 'password';
  }

  if (isEdit) {
    if (els.uName) els.uName.value = user.nombreCompleto || '';
    if (els.uEmail) els.uEmail.value = user.correoElectronico || '';
    if (els.uPhone) els.uPhone.value = user.telefono || '';
    if (els.uRol) {
      els.uRol.value = String(user.rol || 'cliente').toLowerCase();
      els.uRol.disabled = self;
    }
    if (els.uActive) {
      els.uActive.checked = user.estado !== false;
      els.uActive.disabled = self;
    }
    if (els.selfProtectNote) els.selfProtectNote.hidden = !self;
  } else {
    els.userForm?.reset();
    if (els.uRol) {
      els.uRol.value = 'cliente';
      els.uRol.disabled = false;
    }
    if (els.uActive) {
      els.uActive.checked = true;
      els.uActive.disabled = false;
    }
    if (els.selfProtectNote) els.selfProtectNote.hidden = true;
  }

  syncSwitchLabel(els);

  els.drawer?.classList.add('is-open');
  els.drawer?.setAttribute('aria-hidden', 'false');
  els.scrim?.classList.add('is-open');
  document.body.classList.add('is-scroll-locked');
  els.uName?.focus();
}

function closeDrawer(els) {
  els.drawer?.classList.remove('is-open');
  els.drawer?.setAttribute('aria-hidden', 'true');
  els.scrim?.classList.remove('is-open');
  document.body.classList.remove('is-scroll-locked');
  state.editingUser = null;
}

function validateFormValues(els, isEdit) {
  const nombreCompleto = String(els.uName?.value || '').trim();
  const correoElectronico = TcnoAuth.normalizeEmail(els.uEmail?.value);
  const telefono = String(els.uPhone?.value || '').trim();
  const contrasena = String(els.uPassword?.value || '');
  const rol = String(els.uRol?.value || '').trim().toLowerCase();
  const estado = Boolean(els.uActive?.checked);

  const errors = TcnoAuth.validateProfilePayload({
    nombreCompleto,
    correoElectronico,
    telefono
  });

  if (!isEdit) {
    if (contrasena.length < 8 || contrasena.length > 72) {
      errors.contrasena = 'La contraseña debe tener entre 8 y 72 caracteres.';
    } else if (!/[A-Z]/.test(contrasena) || !/[0-9]/.test(contrasena)) {
      errors.contrasena = 'Incluye al menos una letra mayúscula y un número.';
    }
  }

  if (!['cliente', 'admin'].includes(rol)) {
    errors.rol = 'Selecciona un rol válido.';
  }

  return {
    errors,
    payload: {
      nombreCompleto,
      correoElectronico,
      telefono: telefono || null,
      contrasena,
      rol,
      estado
    }
  };
}

function openDetailModal(els, user) {
  if (!els.detailDialog || !user) return;
  state.detailUser = user;

  if (els.detailTitle) els.detailTitle.textContent = user.nombreCompleto;
  if (els.detailId) els.detailId.textContent = `#${user.id}`;
  if (els.detailEmail) els.detailEmail.textContent = user.correoElectronico;
  if (els.detailPhone) els.detailPhone.textContent = user.telefono || 'Sin registrar';
  if (els.detailRol) els.detailRol.replaceChildren(createRoleBadge(user.rol));
  if (els.detailStatus) els.detailStatus.replaceChildren(createStatusBadge(user.estado !== false));
  if (els.detailCreated) els.detailCreated.textContent = TcnoAuth.formatRegistrationDate(user.creadoEn);

  if (typeof els.detailDialog.showModal === 'function') {
    els.detailDialog.showModal();
  } else {
    els.detailDialog.setAttribute('open', '');
  }
}

function closeDetailModal(els) {
  if (!els.detailDialog) return;
  if (typeof els.detailDialog.close === 'function') {
    els.detailDialog.close();
  } else {
    els.detailDialog.removeAttribute('open');
  }
}

function openConfirmDialog(els, user, nextStatus, checkboxEl) {
  state.pendingStatusChange = { user, nextStatus, checkboxEl };

  if (els.confirmTitle) {
    els.confirmTitle.textContent = nextStatus ? '¿Activar cuenta de usuario?' : '¿Desactivar cuenta de usuario?';
  }
  if (els.confirmMsg) {
    els.confirmMsg.textContent = nextStatus
      ? `La cuenta de ${user.nombreCompleto} (${user.correoElectronico}) volverá a tener acceso a tcnocenter.`
      : `La cuenta de ${user.nombreCompleto} (${user.correoElectronico}) no podrá iniciar sesión hasta que sea reactivada.`;
  }
  if (els.confirmOk) {
    els.confirmOk.textContent = nextStatus ? 'Sí, activar' : 'Sí, desactivar';
  }

  els.confirmDialog?.classList.add('is-open');
  els.confirmDialog?.setAttribute('aria-hidden', 'false');
}

function closeConfirmDialog(els, revertCheckbox = true) {
  if (revertCheckbox && state.pendingStatusChange?.checkboxEl) {
    state.pendingStatusChange.checkboxEl.checked = !state.pendingStatusChange.nextStatus;
  }
  state.pendingStatusChange = null;
  els.confirmDialog?.classList.remove('is-open');
  els.confirmDialog?.setAttribute('aria-hidden', 'true');
}

function initAdminClientesView() {
  if (!ensureAdminAccess()) return;

  const els = getElements();
  if (!els.tbody || !els.userForm) return;

  let searchTimer = 0;

  els.btnRefresh?.addEventListener('click', () => {
    showAlert(els.clientsAlert, null, '');
    void loadUsersAndSummary(els);
  });

  els.btnAdd?.addEventListener('click', () => {
    openDrawer(els, null);
  });

  els.fSearch?.addEventListener('input', () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      state.q = String(els.fSearch.value || '').trim();
      state.page = 0;
      void loadUsersAndSummary(els);
    }, 300);
  });

  els.fRol?.addEventListener('change', () => {
    state.rol = els.fRol.value;
    state.page = 0;
    void loadUsersAndSummary(els);
  });

  els.fStatus?.addEventListener('change', () => {
    state.estado = els.fStatus.value;
    state.page = 0;
    void loadUsersAndSummary(els);
  });

  els.btnClear?.addEventListener('click', () => {
    if (els.fSearch) els.fSearch.value = '';
    if (els.fRol) els.fRol.value = '';
    if (els.fStatus) els.fStatus.value = '';
    state.q = '';
    state.rol = '';
    state.estado = '';
    state.page = 0;
    void loadUsersAndSummary(els);
  });

  els.uActive?.addEventListener('change', () => syncSwitchLabel(els));

  els.togglePassword?.addEventListener('click', () => {
    if (!els.uPassword) return;
    const show = els.uPassword.type === 'password';
    els.uPassword.type = show ? 'text' : 'password';
    els.togglePassword.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
    els.togglePassword.innerHTML = `<i class="bi ${show ? 'bi-eye-slash' : 'bi-eye'}"></i>`;
  });

  document.querySelectorAll('#drawer [data-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeDrawer(els));
  });
  els.scrim?.addEventListener('click', () => closeDrawer(els));

  els.tbody.addEventListener('click', (event) => {
    const actionBtn = event.target.closest('button[data-action]');
    if (!actionBtn) return;

    const userId = Number(actionBtn.dataset.userId);
    const user = state.users.find((item) => Number(item.id) === userId);
    if (!user) return;

    if (actionBtn.dataset.action === 'view') {
      openDetailModal(els, user);
    } else if (actionBtn.dataset.action === 'edit') {
      openDrawer(els, user);
    }
  });

  els.tbody.addEventListener('change', (event) => {
    const switchInput = event.target.closest('input[data-action="toggle-status"]');
    if (!switchInput) return;

    const userId = Number(switchInput.dataset.userId);
    const user = state.users.find((item) => Number(item.id) === userId);
    if (!user) return;

    openConfirmDialog(els, user, switchInput.checked, switchInput);
  });

  els.confirmCancel?.addEventListener('click', () => closeConfirmDialog(els, true));

  els.confirmOk?.addEventListener('click', async () => {
    if (!state.pendingStatusChange) return;
    const { user, nextStatus } = state.pendingStatusChange;
    els.confirmOk.disabled = true;

    try {
      await adminApi(`/api/v1/admin/usuarios/${user.id}/estado`, {
        method: 'PATCH',
        body: { estado: nextStatus }
      });
      closeConfirmDialog(els, false);
      showAlert(
        els.clientsAlert,
        'success',
        `La cuenta de ${user.nombreCompleto} fue ${nextStatus ? 'activada' : 'desactivada'} correctamente.`
      );
      await loadUsersAndSummary(els);
    } catch (error) {
      closeConfirmDialog(els, true);
      showAlert(els.clientsAlert, 'error', error.message || 'No se pudo actualizar el estado del usuario.');
    } finally {
      els.confirmOk.disabled = false;
    }
  });

  document.querySelectorAll('[data-close-detail]').forEach((btn) => {
    btn.addEventListener('click', () => closeDetailModal(els));
  });

  els.detailDialog?.addEventListener('click', (event) => {
    const rect = els.detailDialog.getBoundingClientRect();
    const outside =
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom;
    if (outside) closeDetailModal(els);
  });

  els.btnDetailEdit?.addEventListener('click', () => {
    const target = state.detailUser;
    closeDetailModal(els);
    if (target) openDrawer(els, target);
  });

  els.userForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (state.isSaving) return;

    const isEdit = Boolean(state.editingUser);
    const { errors, payload } = validateFormValues(els, isEdit);
    renderFieldErrors(els.userForm, errors);

    if (Object.keys(errors).length > 0) {
      showAlert(els.drawerAlert, 'error', 'Revisa los campos señalados antes de guardar.');
      return;
    }

    state.isSaving = true;
    if (els.btnSave) {
      els.btnSave.disabled = true;
      els.btnSave.textContent = 'Guardando...';
    }
    showAlert(els.drawerAlert, null, '');

    try {
      if (isEdit && isSelfUser(state.editingUser)) {
        // Si el admin edita su propio usuario, rotamos el JWT mediante /api/v1/usuarios/perfil.
        await TcnoAuth.updateProfile({
          nombreCompleto: payload.nombreCompleto,
          correoElectronico: payload.correoElectronico,
          telefono: payload.telefono || ''
        });
        showAlert(els.clientsAlert, 'success', 'Tu perfil de administrador se actualizó correctamente.');
      } else if (isEdit) {
        await adminApi(`/api/v1/admin/usuarios/${state.editingUser.id}`, {
          method: 'PUT',
          body: {
            nombreCompleto: payload.nombreCompleto,
            correoElectronico: payload.correoElectronico,
            telefono: payload.telefono,
            rol: payload.rol,
            estado: payload.estado
          }
        });
        showAlert(els.clientsAlert, 'success', `Usuario ${payload.nombreCompleto} actualizado correctamente.`);
      } else {
        await adminApi('/api/v1/admin/usuarios', {
          method: 'POST',
          body: payload
        });
        state.page = 0;
        showAlert(els.clientsAlert, 'success', `Usuario ${payload.nombreCompleto} creado correctamente.`);
      }

      closeDrawer(els);
      await loadUsersAndSummary(els);
    } catch (error) {
      renderFieldErrors(els.userForm, error.fieldErrors || {});
      showAlert(els.drawerAlert, 'error', error.message || 'No se pudo guardar el usuario.');
    } finally {
      state.isSaving = false;
      if (els.btnSave) {
        els.btnSave.disabled = false;
        els.btnSave.textContent = isEdit ? 'Guardar cambios' : 'Crear usuario';
      }
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (els.confirmDialog?.classList.contains('is-open')) {
      closeConfirmDialog(els, true);
      return;
    }
    if (els.drawer?.classList.contains('is-open')) {
      closeDrawer(els);
    }
  });

  void loadUsersAndSummary(els);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAdminClientesView);
} else {
  initAdminClientesView();
}
