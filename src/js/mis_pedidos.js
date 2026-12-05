// ============================================================================
// mis_pedidos.js — Historial de compras del usuario autenticado
// ============================================================================

import TcnoAuth from './auth.js';

const LOGIN_ORDERS_URL = './index.html?auth=login&reason=pedidos';
const LAST_ORDER_STORAGE_KEY = 'tcno_last_completed_order';

const state = {
  orders: [],
  filter: 'ALL'
};

const STATUS_META = {
  PENDIENTE_PAGO: { label: 'PENDIENTE_PAGO', className: 'tcno-status-badge--pendiente-pago' },
  PAGADO: { label: 'PAGADO', className: 'tcno-status-badge--pagado' },
  VERIFICADO: { label: 'VERIFICADO', className: 'tcno-status-badge--pagado' },
  EN_PREPARACION: { label: 'EN_PREPARACION', className: 'tcno-status-badge--enviado' },
  ENVIADO: { label: 'ENVIADO', className: 'tcno-status-badge--enviado' },
  COMPLETADO: { label: 'COMPLETADO', className: 'tcno-status-badge--pagado' },
  CANCELADO_EXPIRADO: { label: 'CANCELADO_EXPIRADO', className: 'tcno-status-badge--cancelado' }
};

function formatCurrency(value) {
  return `$${Number(value || 0).toLocaleString('es-CO')} COP`;
}

function formatDate(isoDate, withTime = false) {
  if (!isoDate) return '—';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('es-CO', withTime
    ? { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }
    : { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}

function getElements() {
  return {
    filtersWrap: document.querySelector('[data-orders-filters]'),
    filterButtons: document.querySelectorAll('[data-status-filter]'),
    loadingCard: document.querySelector('[data-orders-loading]'),
    errorCard: document.querySelector('[data-orders-error]'),
    errorMsg: document.querySelector('[data-orders-error-msg]'),
    retryBtn: document.querySelector('[data-orders-retry]'),
    emptyCard: document.querySelector('[data-orders-empty]'),
    emptyTitle: document.querySelector('[data-orders-empty-title]'),
    emptyDesc: document.querySelector('[data-orders-empty-desc]'),
    listContainer: document.querySelector('[data-orders-list]')
  };
}

function setViewState(els, view) {
  if (els.loadingCard) els.loadingCard.hidden = view !== 'loading';
  if (els.errorCard) els.errorCard.hidden = view !== 'error';
  if (els.emptyCard) els.emptyCard.hidden = view !== 'empty';
  if (els.listContainer) els.listContainer.hidden = view !== 'list';
}

function matchesFilter(order, filter) {
  const st = String(order.estado || '').toUpperCase();
  if (filter === 'ALL') return true;
  if (filter === 'PAGADO') return st === 'PAGADO' || st === 'VERIFICADO' || st === 'COMPLETADO';
  if (filter === 'PAGADO') return st === 'PAGADO' || st === 'VERIFICADO';
  if (filter === 'ENVIADO') return st === 'ENVIADO' || st === 'EN_PREPARACION';
  return st === filter;
}

function buildOrderCard(order) {
  const meta = STATUS_META[order.estado] || { label: order.estado || 'PENDIENTE_PAGO', className: 'tcno-status-badge--pendiente-pago' };
  const isPendingPayment = order.estado === 'PENDIENTE_PAGO';
  const isCompleted = order.estado === 'COMPLETADO';

  const card = document.createElement('article');
  card.className = 'tcno-checkout-card tcno-order-card';

  // Cabecera de orden
  const head = document.createElement('div');
  head.className = 'tcno-order-card__head';

  const idCol = document.createElement('div');
  const num = document.createElement('h2');
  num.className = 'tcno-order-card__num';
  num.textContent = `Pedido #${order.numeroPedido}`;
  const dateEl = document.createElement('p');
  dateEl.className = 'tcno-order-card__date';
  dateEl.textContent = `Realizado el ${formatDate(order.creadoEn, true)}`;
  idCol.append(num, dateEl);

  const rightCol = document.createElement('div');
  rightCol.className = 'tcno-order-card__summary';
  const badge = document.createElement('span');
  badge.className = `tcno-status-badge ${meta.className}`;
  badge.textContent = meta.label;
  const totalEl = document.createElement('strong');
  totalEl.className = 'tcno-order-card__total';
  totalEl.textContent = formatCurrency(order.total);
  rightCol.append(badge, totalEl);

  head.append(idCol, rightCol);
  card.append(head);

  if (isPendingPayment) {
    const pendingBanner = document.createElement('div');
    pendingBanner.className = 'tcno-checkout-banner tcno-checkout-banner--warn mb-3';
    const icon = document.createElement('i');
    icon.dataset.lucide = 'clock';
    icon.setAttribute('aria-hidden', 'true');
    const textWrap = document.createElement('div');
    const strong = document.createElement('strong');
    strong.textContent = `Pago pendiente por Billetera Virtual QR (vigente hasta ${formatDate(order.expiraEn, true)})`;
    const p = document.createElement('p');
    p.textContent = `Transfiere ${formatCurrency(order.total)} a la llave @boldtcnocenter y envía el comprobante con el #${order.numeroPedido} a ventas@tcnocenter.com.`;
    textWrap.append(strong, p);
    pendingBanner.append(icon, textWrap);

    const viewQrBtn = document.createElement('a');
    viewQrBtn.href = './checkout.html?step=3';
    viewQrBtn.className = 'tcno-checkout-btn tcno-checkout-btn--outline tcno-checkout-btn--sm ms-auto';
    viewQrBtn.textContent = 'Ver QR de pago';
    viewQrBtn.addEventListener('click', () => {
      try {
        sessionStorage.setItem(LAST_ORDER_STORAGE_KEY, JSON.stringify(order));
      } catch {
        // Continuar hacia checkout.html?step=3
      }
    });
    pendingBanner.append(viewQrBtn);
    card.append(pendingBanner);
  }

  if (isCompleted) {
    const completedBanner = document.createElement('div');
    completedBanner.className = 'tcno-checkout-banner tcno-checkout-banner--success';

    const iconWrap = document.createElement('span');
    iconWrap.className = 'tcno-checkout-banner__icon';
    iconWrap.innerHTML = '<i data-lucide="check-circle-2"></i>';

    const msgWrap = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = 'Pedido entregado y completado';
    const desc = document.createElement('p');
    desc.className = 'mb-0';
    desc.textContent = 'Gracias por tu compra en tcnocenter.';
    msgWrap.append(title, desc);

    completedBanner.append(iconWrap, msgWrap);
    card.append(completedBanner);
  }

  // Detalle desplegable
  const details = document.createElement('details');
  details.className = 'tcno-order-details';
  if (isPendingPayment) details.open = true;

  const summary = document.createElement('summary');
  summary.textContent = `Ver detalle de la orden (${(order.items || []).length} ${(order.items || []).length === 1 ? 'ítem' : 'ítems'})`;

  const body = document.createElement('div');
  body.className = 'tcno-order-details__body';

  const itemsList = document.createElement('ul');
  itemsList.className = 'tcno-order-items-list';
  (order.items || []).forEach((item) => {
    const li = document.createElement('li');
    const left = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = item.nombreProducto;
    const variant = document.createElement('small');
    variant.textContent = `Color: ${item.color} · ${item.almacenamiento} GB · ${item.ram} GB RAM · Cantidad: ${item.cantidad}`;
    left.append(title, variant);

    const right = document.createElement('span');
    right.className = 'fw-semibold';
    right.textContent = formatCurrency(item.subtotal);
    li.append(left, right);
    itemsList.append(li);
  });

  const infoGrid = document.createElement('dl');
  infoGrid.className = 'tcno-order-info-grid';

  const addInfo = (label, value) => {
    const div = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = value || '—';
    div.append(dt, dd);
    infoGrid.append(div);
  };

  addInfo('Subtotal', formatCurrency(order.subtotal));
  addInfo(`Envío (${order.transportadora || 'ServiEntrega'})`, Number(order.costoEnvio || 0) === 0 ? '$0 COP' : formatCurrency(order.costoEnvio));
  addInfo('Método de pago', order.metodoPago || 'Pago de contado por Billetera Virtual QR');
  addInfo('Destinatario', `${order.nombreDestinatario || '—'}${order.cedula ? ` · CC ${order.cedula}` : ''}`);
  addInfo('Dirección', `${order.direccionEnvio || '—'}, ${[order.ciudad, order.departamento].filter(Boolean).join(', ')}`);
  addInfo('Contacto', `${order.telefonoContacto || '—'} · ${order.correoContacto || order.correoUsuario || '—'}`);

  body.append(itemsList, infoGrid);
  details.append(summary, body);
  card.append(details);

  return card;
}

function renderOrders(els) {
  if (els.filtersWrap) {
    els.filtersWrap.hidden = state.orders.length === 0;
  }

  const filtered = state.orders.filter((order) => matchesFilter(order, state.filter));
  if (filtered.length === 0) {
    if (state.orders.length > 0 && els.emptyTitle && els.emptyDesc) {
      els.emptyTitle.textContent = 'No hay pedidos con este estado';
      els.emptyDesc.textContent = 'Prueba seleccionar «Todos» para ver el resto de tus órdenes.';
    } else if (els.emptyTitle && els.emptyDesc) {
      els.emptyTitle.textContent = 'Aún no tienes compras registradas';
      els.emptyDesc.textContent = 'Cuando realices un pedido en tcnocenter podrás hacer seguimiento de tu pago QR y envío aquí.';
    }
    setViewState(els, 'empty');
    return;
  }

  els.listContainer.replaceChildren(...filtered.map(buildOrderCard));
  setViewState(els, 'list');

  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    lucide.createIcons();
  }
}

async function fetchOrders(els) {
  setViewState(els, 'loading');

  try {
    const response = await fetch(`${TcnoAuth.getApiBaseUrl()}/api/v1/pedidos?size=20&sort=creadoEn,desc`, {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${TcnoAuth.getToken()}`
      }
    });

    if (response.status === 401) {
      TcnoAuth.clearSessionStorage();
      TcnoAuth.requireAuth({ redirectTo: LOGIN_ORDERS_URL });
      return;
    }

    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const parsed = TcnoAuth.parseApiError(payload, response.status);
      throw new Error(parsed.message);
    }

    state.orders = Array.isArray(payload?.content) ? payload.content : [];
    renderOrders(els);
  } catch (error) {
    if (els.errorMsg) {
      els.errorMsg.textContent = error.message || 'No se pudo obtener tu historial de pedidos.';
    }
    setViewState(els, 'error');
  }
}

function initOrdersPage() {
  if (!TcnoAuth.requireAuth({ redirectTo: LOGIN_ORDERS_URL })) {
    return;
  }

  const els = getElements();
  if (!els.listContainer) return;

  els.filterButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filter = btn.dataset.statusFilter || 'ALL';
      els.filterButtons.forEach((b) => b.classList.toggle('is-active', b === btn));
      renderOrders(els);
    });
  });

  els.retryBtn?.addEventListener('click', () => {
    void fetchOrders(els);
  });

  void fetchOrders(els);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initOrdersPage);
} else {
  initOrdersPage();
}
