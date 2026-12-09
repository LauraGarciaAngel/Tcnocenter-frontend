// Jhoiner - Inicio: integración del dashboard administrativo con el backend
import TcnoAuth, { LOGOUT_NOTICE_KEY } from '../auth.js';

const LOGIN_ADMIN_URL = '../index.html?auth=login&reason=admin';
const PUBLIC_HOME_URL = '../index.html';

const STATUS_META = {
  PENDIENTE_PAGO: { label: 'Pendiente', filter: 'pendiente', className: 'tc-status-badge--pendiente' },
  PAGADO: { label: 'Pagado', filter: 'pendiente', className: 'tc-status-badge--pendiente' },
  VERIFICADO: { label: 'Verificado', filter: 'pendiente', className: 'tc-status-badge--pendiente' },
  EN_PREPARACION: { label: 'En preparación', filter: 'enviado', className: 'tc-status-badge--enviado' },
  ENVIADO: { label: 'Enviado', filter: 'enviado', className: 'tc-status-badge--enviado' },
  COMPLETADO: { label: 'Completado', filter: 'completado', className: 'tc-status-badge--completado' },
  CANCELADO_EXPIRADO: { label: 'Cancelado', filter: 'cancelado', className: 'tc-status-badge--cancelado' }
};

const state = {
  orders: [],
  filter: 'all',
  isLoading: false
};

function ensureAdminAccess() {
  if (!TcnoAuth.isAuthenticated()) {
    sessionStorage.setItem('tcno_auth_redirect', window.location.pathname + window.location.search);
    window.location.replace(LOGIN_ADMIN_URL);
    return null;
  }

  const user = TcnoAuth.getCurrentUser();
  if (!user || user.rol !== 'admin') {
    sessionStorage.setItem(LOGOUT_NOTICE_KEY, 'Acceso restringido: esta sección es exclusiva para administradores.');
    window.location.replace(PUBLIC_HOME_URL);
    return null;
  }

  return user;
}

async function adminApi(path) {
  const token = TcnoAuth.getToken();
  if (!token) throw new Error('Tu sesión administrativa expiró.');

  let response;
  try {
    response = await fetch(`${TcnoAuth.getApiBaseUrl()}${path}`, {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`
      }
    });
  } catch {
    throw new Error('No pudimos conectar con el servidor de Tcnocenter.');
  }

  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const parsed = TcnoAuth.parseApiError(payload, response.status);

    if (response.status === 401) {
      TcnoAuth.clearSessionStorage();
      window.location.replace(LOGIN_ADMIN_URL);
    } else if (response.status === 403) {
      window.location.replace(PUBLIC_HOME_URL);
    }

    throw new Error(parsed.message);
  }

  return response.status === 204 ? null : response.json();
}

function formatCurrency(value) {
  return `${Number(value || 0).toLocaleString('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0
  })}`;
}

function formatInteger(value) {
  return Number(value || 0).toLocaleString('es-CO');
}

function formatDate(isoDate) {
  if (!isoDate) return '—';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-CO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  }).format(date);
}

function getStatusMeta(status) {
  return STATUS_META[status] || {
    label: String(status || 'Sin estado').replaceAll('_', ' ').toLowerCase(),
    filter: 'all',
    className: 'tc-status-badge--pendiente'
  };
}

function getInitials(name) {
  const parts = String(name || 'Cliente').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function setText(id, value) {
  const element = document.getElementById(id);
  if (element) element.textContent = value;
}

function renderKpis(data) {
  setText('kpiSalesToday', formatCurrency(data.ventasHoy));
  setText('kpiNewOrders', formatInteger(data.pedidosNuevos));
  setText('kpiRegisteredClients', formatInteger(data.clientesRegistrados));
  setText('kpiActiveStock', formatInteger(data.productosEnStock));

  setText('kpiSalesTodayHint', `${formatInteger(data.pedidosHoy)} pedidos registrados hoy`);
  setText('kpiNewOrdersHint', 'pendientes de procesar');
  setText('kpiNewOrdersPriority', `${formatInteger(data.pedidosNuevos)} prioritarios`);
  setText('kpiStockAlert', `${formatInteger(data.variantesConStockBajo)} stock bajo`);

  const priorityPill = document.getElementById('kpiNewOrdersPriority');
  if (priorityPill) {
    priorityPill.innerHTML = `<i class="bi bi-lightning-charge-fill" aria-hidden="true"></i> ${formatInteger(data.pedidosNuevos)} prioritarios`;
  }
  const stockPill = document.getElementById('kpiStockAlert');
  if (stockPill) {
    stockPill.innerHTML = `<i class="bi bi-exclamation-triangle-fill" aria-hidden="true"></i> ${formatInteger(data.variantesConStockBajo)} stock bajo`;
  }
}

function createStatusBadge(order) {
  const meta = getStatusMeta(order.estado);
  const badge = document.createElement('span');
  badge.className = `tc-status-badge ${meta.className}`;
  badge.textContent = meta.label;
  return badge;
}

function createOrderRow(order) {
  const meta = getStatusMeta(order.estado);
  const row = document.createElement('tr');
  row.dataset.status = meta.filter;
  row.dataset.orderId = String(order.id);

  const idCell = document.createElement('td');
  idCell.className = 'tc-orders-table__id';
  idCell.textContent = `#${order.numeroPedido || order.id}`;

  const customerCell = document.createElement('td');
  const customer = document.createElement('div');
  customer.className = 'tc-customer';
  const avatar = document.createElement('span');
  avatar.className = 'tc-customer__avatar';
  avatar.setAttribute('aria-hidden', 'true');
  avatar.textContent = getInitials(order.nombreDestinatario);
  const info = document.createElement('div');
  info.className = 'tc-customer__info';
  const name = document.createElement('span');
  name.className = 'tc-customer__name';
  name.textContent = order.nombreDestinatario || 'Cliente';
  const email = document.createElement('small');
  email.className = 'tc-customer__email';
  email.textContent = order.correoContacto || order.correoUsuario || 'Sin correo';
  info.append(name, email);
  customer.append(avatar, info);
  customerCell.append(customer);

  const dateCell = document.createElement('td');
  dateCell.className = 'tc-orders-table__date';
  const time = document.createElement('time');
  time.dateTime = order.creadoEn || '';
  time.textContent = formatDate(order.creadoEn);
  dateCell.append(time);

  const amountCell = document.createElement('td');
  amountCell.className = 'tc-orders-table__amount text-end';
  amountCell.textContent = formatCurrency(order.total);

  const statusCell = document.createElement('td');
  statusCell.append(createStatusBadge(order));

  const actionCell = document.createElement('td');
  actionCell.className = 'text-end';
  const detailButton = document.createElement('button');
  detailButton.type = 'button';
  detailButton.className = 'tc-action-btn';
  detailButton.dataset.orderId = String(order.id);
  detailButton.setAttribute('aria-label', `Ver detalle del pedido #${order.numeroPedido || order.id}`);
  const eye = document.createElement('i');
  eye.className = 'bi bi-eye';
  eye.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span');
  label.textContent = 'Ver detalle';
  detailButton.append(eye, label);
  actionCell.append(detailButton);

  row.append(idCell, customerCell, dateCell, amountCell, statusCell, actionCell);
  row._order = order;
  return row;
}

function applyFilter() {
  const tableBody = document.getElementById('recentOrdersBody');
  const emptyRow = document.getElementById('ordersEmptyRow');
  const countBadge = document.getElementById('ordersCountBadge');
  if (!tableBody) return;

  let visibleCount = 0;
  tableBody.querySelectorAll('tr[data-status]').forEach((row) => {
    const matches = state.filter === 'all' || row.dataset.status === state.filter;
    row.hidden = !matches;
    if (matches) visibleCount += 1;
  });

  if (emptyRow) emptyRow.hidden = visibleCount > 0;
  if (countBadge) countBadge.textContent = `${visibleCount} ${visibleCount === 1 ? 'pedido' : 'pedidos'}`;
}

function renderOrders(orders) {
  const tableBody = document.getElementById('recentOrdersBody');
  if (!tableBody) return;

  tableBody.replaceChildren();
  state.orders = Array.isArray(orders) ? orders : [];

  if (state.orders.length === 0) {
    const emptyRow = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 6;
    cell.className = 'tc-orders-table__empty';
    cell.textContent = 'No hay pedidos recientes registrados.';
    emptyRow.append(cell);
    tableBody.append(emptyRow);
  } else {
    state.orders.forEach((order) => tableBody.append(createOrderRow(order)));
  }

  applyFilter();
}

function openOrderDialog(order) {
  const dialog = document.getElementById('orderDetailDialog');
  setText('orderDialogTitle', `#${order.numeroPedido || order.id}`);
  setText('dialogCustomerName', order.nombreDestinatario || 'Cliente');
  setText('dialogCustomerEmail', order.correoContacto || order.correoUsuario || '—');
  setText('dialogOrderDate', formatDate(order.creadoEn));
  setText('dialogOrderAmount', formatCurrency(order.total));

  const statusContainer = document.getElementById('dialogOrderStatus');
  if (statusContainer) {
    statusContainer.replaceChildren(createStatusBadge(order));
  }

  if (dialog) {
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }
}

function exportVisibleOrders() {
  const visibleOrders = state.orders.filter((order) => {
    if (state.filter === 'all') return true;
    return getStatusMeta(order.estado).filter === state.filter;
  });

  const headers = ['ID Pedido', 'Cliente', 'Correo', 'Fecha y hora', 'Total', 'Estado'];
  const lines = [headers.join(',')];

  visibleOrders.forEach((order) => {
    const meta = getStatusMeta(order.estado);
    const values = [
      `#${order.numeroPedido || order.id}`,
      order.nombreDestinatario || 'Cliente',
      order.correoContacto || order.correoUsuario || '',
      formatDate(order.creadoEn),
      String(order.total || 0),
      meta.label
    ].map((value) => `"${String(value).replaceAll('"', '""')}"`);
    lines.push(values.join(','));
  });

  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'reporte-pedidos-tcnocenter.csv';
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function showLoadError(message) {
  const tableBody = document.getElementById('recentOrdersBody');
  if (tableBody) {
    tableBody.replaceChildren();
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 6;
    cell.className = 'tc-orders-table__empty';
    cell.textContent = message;
    row.append(cell);
    tableBody.append(row);
  }
  ['kpiSalesToday', 'kpiNewOrders', 'kpiRegisteredClients', 'kpiActiveStock'].forEach((id) => setText(id, '—'));
}

async function loadDashboard() {
  if (state.isLoading) return;
  state.isLoading = true;

  const refreshBtn = document.getElementById('btnRefreshDash');
  const lastUpdatedEl = document.getElementById('dashLastUpdated');
  if (refreshBtn) {
    refreshBtn.disabled = true;
    refreshBtn.classList.add('is-refreshing');
  }

  try {
    const data = await adminApi('/api/v1/admin/dashboard');
    renderKpis(data);
    renderOrders(data.pedidosRecientes);

    const updatedAt = data.actualizadoEn ? new Date(data.actualizadoEn) : new Date();
    if (lastUpdatedEl && !Number.isNaN(updatedAt.getTime())) {
      const formattedTime = new Intl.DateTimeFormat('es-CO', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
      }).format(updatedAt);
      lastUpdatedEl.dateTime = updatedAt.toISOString();
      lastUpdatedEl.textContent = `Hoy, ${formattedTime}`;
    }
  } catch (error) {
    showLoadError(error.message || 'No se pudo cargar el resumen del dashboard.');
  } finally {
    state.isLoading = false;
    if (refreshBtn) {
      refreshBtn.disabled = false;
      refreshBtn.classList.remove('is-refreshing');
    }
  }
}

function initDashboardView() {
  if (!ensureAdminAccess()) return;

  if (typeof window.bootstrap !== 'undefined' && window.bootstrap.Tooltip) {
    document.querySelectorAll('[data-bs-toggle="tooltip"]').forEach((trigger) => {
      new window.bootstrap.Tooltip(trigger);
    });
  }

  document.querySelectorAll('[data-order-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      state.filter = button.dataset.orderFilter || 'all';
      document.querySelectorAll('[data-order-filter]').forEach((item) => {
        const active = item === button;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-pressed', String(active));
      });
      applyFilter();
    });
  });

  document.getElementById('btnRefreshDash')?.addEventListener('click', loadDashboard);
  document.getElementById('btnExportCsv')?.addEventListener('click', exportVisibleOrders);

  const tableBody = document.getElementById('recentOrdersBody');
  tableBody?.addEventListener('click', (event) => {
    const button = event.target.closest('.tc-action-btn');
    if (!button) return;
    const row = button.closest('tr');
    if (!row?._order) return;
    openOrderDialog(row._order);
  });

  document.querySelectorAll('[data-close-dialog]').forEach((button) => {
    button.addEventListener('click', () => {
      const dialog = document.getElementById('orderDetailDialog');
      if (typeof dialog?.close === 'function') dialog.close();
      else dialog?.removeAttribute('open');
    });
  });

  const dialog = document.getElementById('orderDetailDialog');
  dialog?.addEventListener('click', (event) => {
    const rect = dialog.getBoundingClientRect();
    const outside = event.clientX < rect.left || event.clientX > rect.right ||
      event.clientY < rect.top || event.clientY > rect.bottom;
    if (outside && typeof dialog.close === 'function') dialog.close();
  });

  loadDashboard();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initDashboardView);
} else {
  initDashboardView();
}
// Jhoiner - Fin: integración del dashboard administrativo con el backend

