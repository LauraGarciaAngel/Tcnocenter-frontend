// ============================================================================
// admin_pedidos.js — Gestión administrativa de pedidos en tcnocenter
// ============================================================================

import TcnoAuth, { LOGOUT_NOTICE_KEY } from '../auth.js';

const LOGIN_ADMIN_URL = '../index.html?auth=login&reason=admin';
const PUBLIC_HOME_URL = '../index.html';
const PAGE_SIZE = 10;

const STATUS_META = {
  PENDIENTE_PAGO: { label: 'PENDIENTE_PAGO', className: 'tcno-status-badge--pendiente-pago' },
  PAGADO: { label: 'PAGADO', className: 'tcno-status-badge--pagado' },
  VERIFICADO: { label: 'VERIFICADO', className: 'tcno-status-badge--pagado' },
  EN_PREPARACION: { label: 'EN_PREPARACION', className: 'tcno-status-badge--enviado' },
  ENVIADO: { label: 'ENVIADO', className: 'tcno-status-badge--enviado' },
  COMPLETADO: { label: 'COMPLETADO', className: 'tcno-status-badge--pagado' },
  CANCELADO_EXPIRADO: { label: 'CANCELADO_EXPIRADO', className: 'tcno-status-badge--cancelado' }
};

const state = {
  page: 0,
  size: PAGE_SIZE,
  q: '',
  estado: '',
  orders: [],
  totalElements: 0,
  totalPages: 0,
  activeOrder: null,
  confirmAction: null,
  isMutating: false
};

function formatCurrency(value) {
  return `$${Number(value || 0).toLocaleString('es-CO')} COP`;
}

function formatDate(isoDate, withTime = true) {
  if (!isoDate) return '—';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('es-CO', withTime
    ? { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }
    : { day: '2-digit', month: 'short', year: 'numeric' }).format(d);
}

function isExpiredPending(order) {
  if (order?.estado !== 'PENDIENTE_PAGO' || !order?.expiraEn) return false;
  const exp = new Date(order.expiraEn).getTime();
  return Number.isFinite(exp) && exp < Date.now();
}

function getElements() {
  return {
    btnRefresh: document.getElementById('btnRefresh'),
    btnExpire: document.getElementById('btnExpire'),
    btnExport: document.getElementById('btnExport'),
    kpiTotal: document.getElementById('kpiTotal'),
    kpiRevenue: document.getElementById('kpiRevenue'),
    kpiPending: document.getElementById('kpiPending'),
    kpiPaid: document.getElementById('kpiPaid'),
    kpiPaidRing: document.getElementById('kpiPaidRing'),
    kpiPaidPct: document.getElementById('kpiPaidPct'),
    kpiCancelled: document.getElementById('kpiCancelled'),
    kpiCancelledPct: document.getElementById('kpiCancelledPct'),
    fSearch: document.getElementById('fSearch'),
    fEstado: document.getElementById('fEstado'),
    btnClear: document.getElementById('btnClear'),
    ordersAlert: document.getElementById('ordersAlert'),
    tbody: document.getElementById('tbody'),
    counter: document.getElementById('counter'),
    pager: document.getElementById('pager'),
    drawer: document.getElementById('orderDrawer'),
    scrim: document.getElementById('scrim'),
    drawerTitle: document.getElementById('drawerTitle'),
    drawerSub: document.getElementById('drawerSub'),
    drawerAlert: document.getElementById('drawerAlert'),
    drawerStatusBadge: document.getElementById('drawerStatusBadge'),
    drawerDates: document.getElementById('drawerDates'),
    drawerQuickActions: document.getElementById('drawerQuickActions'),
    btnConfirmPayment: document.getElementById('btnConfirmPayment'),
    btnCancelOrder: document.getElementById('btnCancelOrder'),
    drawerStatusSelect: document.getElementById('drawerStatusSelect'),
    btnApplyStatus: document.getElementById('btnApplyStatus'),
    drawerCancelledHint: document.getElementById('drawerCancelledHint'),
    drawerItems: document.getElementById('drawerItems'),
    drawerSubtotal: document.getElementById('drawerSubtotal'),
    drawerShippingName: document.getElementById('drawerShippingName'),
    drawerShippingCost: document.getElementById('drawerShippingCost'),
    drawerPayment: document.getElementById('drawerPayment'),
    drawerTotal: document.getElementById('drawerTotal'),
    drawerRecipient: document.getElementById('drawerRecipient'),
    drawerCedula: document.getElementById('drawerCedula'),
    drawerEmail: document.getElementById('drawerEmail'),
    drawerPhone: document.getElementById('drawerPhone'),
    drawerAddress: document.getElementById('drawerAddress'),
    drawerLocation: document.getElementById('drawerLocation'),
    confirmDialog: document.getElementById('confirmDialog'),
    confirmTitle: document.getElementById('confirmTitle'),
    confirmMsg: document.getElementById('confirmMsg'),
    confirmWarn: document.getElementById('confirmWarn'),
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

async function adminApi(path, { method = 'GET', body, responseType = 'json' } = {}) {
  const token = TcnoAuth.getToken();
  if (!token) {
    window.location.replace(LOGIN_ADMIN_URL);
    throw new Error('Sesión expirada.');
  }

  const headers = {
    Accept: responseType === 'blob' ? 'text/csv' : 'application/json',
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
    throw new Error('No pudimos conectar con el servidor de tcnocenter.');
  }

  if (response.status === 204) return null;

  if (!response.ok) {
    const errPayload = await response.json().catch(() => null);
    const parsed = TcnoAuth.parseApiError(errPayload, response.status);
    if (response.status === 401) {
      TcnoAuth.clearSessionStorage();
      window.location.replace(LOGIN_ADMIN_URL);
    } else if (response.status === 403) {
      window.location.replace(PUBLIC_HOME_URL);
    }
    throw new Error(parsed.message);
  }

  return responseType === 'blob' ? response.blob() : response.json().catch(() => null);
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

function createStatusBadge(estado) {
  const meta = STATUS_META[estado] || {
    label: estado || 'PENDIENTE_PAGO',
    className: 'tcno-status-badge--pendiente-pago'
  };
  const span = document.createElement('span');
  span.className = `tcno-status-badge ${meta.className}`;
  span.textContent = meta.label;
  return span;
}

function renderSummary(els, summary) {
  const total = Number(summary?.totalPedidos || 0);
  const pendientes = Number(summary?.pendientesPago || 0);
  const pagados = Number(summary?.pagadosVerificados || 0) + Number(summary?.enProcesoEnviados || 0);
  const cancelados = Number(summary?.canceladosExpirados || 0);
  const ingresos = Number(summary?.ingresosConfirmados || 0);

  const pctPaid = total > 0 ? Math.round((pagados * 100) / total) : 0;
  const pctCancelled = total > 0 ? Math.round((cancelados * 100) / total) : 0;

  if (els.kpiTotal) els.kpiTotal.textContent = String(total);
  if (els.kpiRevenue) els.kpiRevenue.textContent = formatCurrency(ingresos);
  if (els.kpiPending) els.kpiPending.textContent = String(pendientes);
  if (els.kpiPaid) els.kpiPaid.textContent = String(pagados);
  if (els.kpiPaidPct) els.kpiPaidPct.textContent = `${pctPaid}%`;
  if (els.kpiPaidRing) els.kpiPaidRing.style.setProperty('--p', String(pctPaid));
  if (els.kpiCancelled) els.kpiCancelled.textContent = String(cancelados);
  if (els.kpiCancelledPct) els.kpiCancelledPct.textContent = `${pctCancelled}%`;
}

function renderTable(els) {
  if (!els.tbody) return;
  els.tbody.replaceChildren();

  if (!state.orders.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 6;
    td.className = 'tca-empty-row';
    td.textContent = 'No se encontraron pedidos con los filtros seleccionados.';
    tr.append(td);
    els.tbody.append(tr);
    return;
  }

  state.orders.forEach((order) => {
    const tr = document.createElement('tr');
    const expired = isExpiredPending(order);

    // 1. Pedido
    const tdOrder = document.createElement('td');
    const numStrong = document.createElement('strong');
    numStrong.className = 'd-block';
    numStrong.textContent = `#${order.numeroPedido}`;
    const dateSmall = document.createElement('small');
    dateSmall.className = 'text-secondary d-block';
    dateSmall.textContent = formatDate(order.creadoEn, true);
    tdOrder.append(numStrong, dateSmall);
    if (expired) {
      const expTag = document.createElement('span');
      expTag.className = 'tca-order-expired-tag';
      expTag.textContent = 'Vencido >24h';
      tdOrder.append(expTag);
    }

    // 2. Cliente
    const tdClient = document.createElement('td');
    const clientStrong = document.createElement('strong');
    clientStrong.className = 'd-block';
    clientStrong.textContent = order.nombreDestinatario || '—';
    const clientSmall = document.createElement('small');
    clientSmall.className = 'text-secondary d-block';
    clientSmall.textContent = `${order.correoContacto || order.correoUsuario || '—'}${order.cedula ? ` · CC ${order.cedula}` : ''}`;
    tdClient.append(clientStrong, clientSmall);

    // 3. Envío / Ítems
    const tdShip = document.createElement('td');
    const shipStrong = document.createElement('span');
    shipStrong.className = 'd-block fw-semibold';
    shipStrong.textContent = order.transportadora || 'ServiEntrega';
    const itemsCount = (order.items || []).reduce((sum, item) => sum + Number(item.cantidad || 0), 0);
    const shipSmall = document.createElement('small');
    shipSmall.className = 'text-secondary';
    shipSmall.textContent = `${itemsCount} ${itemsCount === 1 ? 'unidad' : 'unidades'} · ${order.ciudad || '—'}`;
    tdShip.append(shipStrong, shipSmall);

    // 4. Total
    const tdTotal = document.createElement('td');
    tdTotal.className = 'text-end fw-bold';
    tdTotal.textContent = formatCurrency(order.total);

    // 5. Estado
    const tdStatus = document.createElement('td');
    tdStatus.append(createStatusBadge(order.estado));

    // 6. Acciones
    const tdActions = document.createElement('td');
    tdActions.className = 'text-center';
    const manageBtn = document.createElement('button');
    manageBtn.type = 'button';
    manageBtn.className = 'tca-btn tca-btn--ghost tca-btn--sm';
    manageBtn.innerHTML = '<i class="bi bi-sliders"></i>Gestionar';
    manageBtn.addEventListener('click', () => openDrawer(els, order));
    tdActions.append(manageBtn);

    tr.append(tdOrder, tdClient, tdShip, tdTotal, tdStatus, tdActions);
    els.tbody.append(tr);
  });
}

function renderPagination(els) {
  if (els.counter) {
    const from = state.totalElements === 0 ? 0 : state.page * state.size + 1;
    const to = Math.min(state.totalElements, (state.page + 1) * state.size);
    els.counter.textContent = state.totalElements === 0
      ? 'Mostrando 0 de 0 pedidos'
      : `Mostrando ${from}–${to} de ${state.totalElements} ${state.totalElements === 1 ? 'pedido' : 'pedidos'}`;
  }

  if (!els.pager) return;
  els.pager.replaceChildren();
  if (state.totalPages <= 1) return;

  const createBtn = (label, targetPage, { disabled = false, active = false, ariaLabel } = {}) => {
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
        void loadOrdersAndSummary(els);
      }
    });
    li.append(btn);
    return li;
  };

  els.pager.append(createBtn('‹', state.page - 1, { disabled: state.page <= 0, ariaLabel: 'Página anterior' }));
  for (let i = 0; i < state.totalPages; i += 1) {
    els.pager.append(createBtn(String(i + 1), i, { active: i === state.page, ariaLabel: `Página ${i + 1}` }));
  }
  els.pager.append(createBtn('›', state.page + 1, { disabled: state.page >= state.totalPages - 1, ariaLabel: 'Página siguiente' }));
}

function syncClearButton(els) {
  if (els.btnClear) {
    els.btnClear.disabled = !state.q && !state.estado;
  }
}

async function loadOrdersAndSummary(els) {
  syncClearButton(els);

  const params = new URLSearchParams({
    page: String(state.page),
    size: String(state.size),
    sort: 'creadoEn,desc'
  });
  if (state.q) params.set('q', state.q);
  if (state.estado) params.set('estado', state.estado);

  try {
    const [pageData, summaryData] = await Promise.all([
      adminApi(`/api/v1/admin/pedidos?${params.toString()}`),
      adminApi('/api/v1/admin/pedidos/resumen')
    ]);

    state.orders = Array.isArray(pageData?.content) ? pageData.content : [];
    state.totalElements = Number(pageData?.totalElements || 0);
    state.totalPages = Number(pageData?.totalPages || 0);

    renderSummary(els, summaryData);
    renderTable(els);
    renderPagination(els);

    if (state.activeOrder) {
      const updatedActive = state.orders.find((o) => Number(o.id) === Number(state.activeOrder.id));
      if (updatedActive) populateDrawer(els, updatedActive);
    }
  } catch (error) {
    showAlert(els.ordersAlert, 'error', error.message || 'No se pudieron cargar los pedidos.');
    if (els.tbody && state.orders.length === 0) {
      els.tbody.innerHTML = '<tr><td colspan="6" class="tca-empty-row">No se pudo cargar el listado de pedidos.</td></tr>';
    }
  }
}

function populateDrawer(els, order) {
  state.activeOrder = order;
  const isCancelled = order.estado === 'CANCELADO_EXPIRADO';
  const isPendingPayment = order.estado === 'PENDIENTE_PAGO';

  if (els.drawerTitle) els.drawerTitle.textContent = `#${order.numeroPedido}`;
  if (els.drawerSub) els.drawerSub.textContent = `${order.nombreDestinatario || 'Cliente'} · ${order.correoUsuario || ''}`;
  if (els.drawerStatusBadge) els.drawerStatusBadge.replaceChildren(createStatusBadge(order.estado));

  if (els.drawerDates) {
    const createdTxt = `Creado: ${formatDate(order.creadoEn, true)}`;
    const expiryTxt = order.expiraEn ? ` · Expira: ${formatDate(order.expiraEn, true)}` : '';
    els.drawerDates.textContent = `${createdTxt}${expiryTxt}`;
  }

  if (els.drawerQuickActions) {
    els.drawerQuickActions.hidden = !isPendingPayment;
  }

  if (els.drawerStatusSelect) {
    els.drawerStatusSelect.value = order.estado || 'PENDIENTE_PAGO';
    els.drawerStatusSelect.disabled = isCancelled;
  }
  if (els.btnApplyStatus) els.btnApplyStatus.disabled = isCancelled;
  if (els.drawerCancelledHint) els.drawerCancelledHint.hidden = !isCancelled;

  if (els.drawerItems) {
    els.drawerItems.replaceChildren();
    (order.items || []).forEach((item) => {
      const li = document.createElement('li');
      const left = document.createElement('div');
      const nameStrong = document.createElement('strong');
      nameStrong.textContent = item.nombreProducto;
      const metaSmall = document.createElement('small');
      metaSmall.textContent = `${item.color} · ${item.almacenamiento} GB · ${item.ram} GB RAM · Cant. ${item.cantidad}`;
      left.append(nameStrong, metaSmall);

      const priceEl = document.createElement('span');
      priceEl.className = 'fw-semibold';
      priceEl.textContent = formatCurrency(item.subtotal);
      li.append(left, priceEl);
      els.drawerItems.append(li);
    });
  }

  if (els.drawerSubtotal) els.drawerSubtotal.textContent = formatCurrency(order.subtotal);
  if (els.drawerShippingName) els.drawerShippingName.textContent = order.transportadora || 'ServiEntrega';
  if (els.drawerShippingCost) els.drawerShippingCost.textContent = formatCurrency(order.costoEnvio || 0);
  if (els.drawerPayment) els.drawerPayment.textContent = order.metodoPago || 'Pago de contado por Billetera Virtual QR';
  if (els.drawerTotal) els.drawerTotal.textContent = formatCurrency(order.total);

  if (els.drawerRecipient) els.drawerRecipient.textContent = order.nombreDestinatario || '—';
  if (els.drawerCedula) els.drawerCedula.textContent = order.cedula || '—';
  if (els.drawerEmail) els.drawerEmail.textContent = order.correoContacto || order.correoUsuario || '—';
  if (els.drawerPhone) els.drawerPhone.textContent = order.telefonoContacto || '—';
  if (els.drawerAddress) els.drawerAddress.textContent = order.direccionEnvio || '—';
  if (els.drawerLocation) {
    els.drawerLocation.textContent = [order.ciudad, order.departamento].filter(Boolean).join(', ') || '—';
  }
}

function openDrawer(els, order) {
  showAlert(els.drawerAlert, null, '');
  populateDrawer(els, order);
  els.drawer?.classList.add('is-open');
  els.drawer?.setAttribute('aria-hidden', 'false');
  els.scrim?.classList.add('is-open');
  document.body.classList.add('is-scroll-locked');
}

function closeDrawer(els) {
  els.drawer?.classList.remove('is-open');
  els.drawer?.setAttribute('aria-hidden', 'true');
  els.scrim?.classList.remove('is-open');
  document.body.classList.remove('is-scroll-locked');
  state.activeOrder = null;
}

function openConfirmDialog(els, { title, message, warn, onConfirm }) {
  state.confirmAction = onConfirm;
  if (els.confirmTitle) els.confirmTitle.textContent = title;
  if (els.confirmMsg) els.confirmMsg.textContent = message;
  if (els.confirmWarn) els.confirmWarn.textContent = warn;
  els.confirmDialog?.classList.add('is-open');
  els.confirmDialog?.setAttribute('aria-hidden', 'false');
}

function closeConfirmDialog(els) {
  state.confirmAction = null;
  els.confirmDialog?.classList.remove('is-open');
  els.confirmDialog?.setAttribute('aria-hidden', 'true');
}

async function applyOrderStatusChange(els, order, nextStatus) {
  if (!order || state.isMutating) return;
  if (order.estado === nextStatus) return;

  const performChange = async () => {
    state.isMutating = true;
    showAlert(els.drawerAlert, null, '');
    try {
      const updated = await adminApi(`/api/v1/admin/pedidos/${order.id}/estado`, {
        method: 'PATCH',
        body: { estado: nextStatus }
      });
      populateDrawer(els, updated);
      showAlert(
        els.ordersAlert,
        'success',
        `Pedido #${updated.numeroPedido} actualizado a ${updated.estado}.`
      );
      showAlert(
        els.drawerAlert,
        'success',
        `Estado actualizado correctamente a ${updated.estado}.`
      );
      await loadOrdersAndSummary(els);
    } catch (error) {
      showAlert(els.drawerAlert, 'error', error.message || 'No se pudo actualizar el estado del pedido.');
    } finally {
      state.isMutating = false;
    }
  };

  if (nextStatus === 'CANCELADO_EXPIRADO') {
    openConfirmDialog(els, {
      title: `¿Cancelar / expirar #${order.numeroPedido}?`,
      message: 'Se liberará el stock de las variantes reservadas y la orden quedará cerrada en estado CANCELADO_EXPIRADO.',
      warn: 'Un pedido cancelado o expirado no puede reactivarse.',
      onConfirm: performChange
    });
    return;
  }

  await performChange();
}

function initAdminPedidos() {
  if (!ensureAdminAccess()) return;

  const els = getElements();
  if (!els.tbody || !els.drawer) return;

  let searchTimer = 0;

  els.btnRefresh?.addEventListener('click', () => {
    showAlert(els.ordersAlert, null, '');
    void loadOrdersAndSummary(els);
  });

  els.btnExpire?.addEventListener('click', () => {
    openConfirmDialog(els, {
      title: '¿Expirar pedidos vencidos (>24h)?',
      message: 'Todos los pedidos en PENDIENTE_PAGO cuya vigencia de 24 horas haya vencido pasarán a CANCELADO_EXPIRADO y devolverán su stock.',
      warn: 'Esta acción se ejecutará sobre todas las órdenes vencidas.',
      onConfirm: async () => {
        try {
          const res = await adminApi('/api/v1/admin/pedidos/expirar-vencidos', { method: 'POST' });
          const count = Number(res?.pedidosExpirados || 0);
          showAlert(
            els.ordersAlert,
            'success',
            count === 0
              ? 'No hay pedidos pendientes vencidos por expirar.'
              : `Se expiraron ${count} ${count === 1 ? 'pedido vencido' : 'pedidos vencidos'} y se liberó su stock.`
          );
          await loadOrdersAndSummary(els);
        } catch (error) {
          showAlert(els.ordersAlert, 'error', error.message || 'No se pudieron expirar los pedidos vencidos.');
        }
      }
    });
  });

  els.btnExport?.addEventListener('click', async () => {
    try {
      const blob = await adminApi('/api/v1/admin/pedidos/export.csv', { responseType: 'blob' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'pedidos-tcnocenter.csv';
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      showAlert(els.ordersAlert, 'error', error.message || 'No se pudo exportar el CSV de pedidos.');
    }
  });

  els.fSearch?.addEventListener('input', () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      state.q = String(els.fSearch.value || '').trim();
      state.page = 0;
      void loadOrdersAndSummary(els);
    }, 300);
  });

  els.fEstado?.addEventListener('change', () => {
    state.estado = els.fEstado.value;
    state.page = 0;
    void loadOrdersAndSummary(els);
  });

  els.btnClear?.addEventListener('click', () => {
    if (els.fSearch) els.fSearch.value = '';
    if (els.fEstado) els.fEstado.value = '';
    state.q = '';
    state.estado = '';
    state.page = 0;
    void loadOrdersAndSummary(els);
  });

  els.btnConfirmPayment?.addEventListener('click', () => {
    void applyOrderStatusChange(els, state.activeOrder, 'PAGADO');
  });

  els.btnCancelOrder?.addEventListener('click', () => {
    void applyOrderStatusChange(els, state.activeOrder, 'CANCELADO_EXPIRADO');
  });

  els.btnApplyStatus?.addEventListener('click', () => {
    const target = els.drawerStatusSelect?.value;
    if (target) void applyOrderStatusChange(els, state.activeOrder, target);
  });

  document.querySelectorAll('[data-close-drawer]').forEach((btn) => {
    btn.addEventListener('click', () => closeDrawer(els));
  });
  els.scrim?.addEventListener('click', () => closeDrawer(els));

  els.confirmCancel?.addEventListener('click', () => closeConfirmDialog(els));
  els.confirmOk?.addEventListener('click', async () => {
    const fn = state.confirmAction;
    closeConfirmDialog(els);
    if (typeof fn === 'function') await fn();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (els.confirmDialog?.classList.contains('is-open')) {
      closeConfirmDialog(els);
      return;
    }
    if (els.drawer?.classList.contains('is-open')) {
      closeDrawer(els);
    }
  });

  void loadOrdersAndSummary(els);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAdminPedidos);
} else {
  initAdminPedidos();
}
