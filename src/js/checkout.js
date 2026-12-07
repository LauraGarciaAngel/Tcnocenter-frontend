// ============================================================================
// checkout.js — Checkout en 3 etapas (Stepper) + Sincronización Backend
// ============================================================================

import TcnoAuth from './auth.js';

const LOGIN_CHECKOUT_URL = './index.html?auth=login&reason=checkout';
const LAST_ORDER_STORAGE_KEY = 'tcno_last_completed_order';
const CHECKOUT_DRAFT_KEY = 'tcno_checkout_draft';
const MAX_ITEMS = 2;

const DEFAULT_SHIPPING_METHODS = [
  {
    codigo: 'SERVIENTREGA',
    nombre: 'ServiEntrega',
    tiempoEstimado: '1–2 días hábiles',
    costo: 18250
  },
  {
    codigo: 'COORDINADORA',
    nombre: 'Coordinadora',
    tiempoEstimado: '2–3 días hábiles',
    costo: 16500
  },
  {
    codigo: 'RECOGIDA_TIENDA',
    nombre: 'Recogida en tienda (C. C. Avenida Chile)',
    tiempoEstimado: 'Mismo día hábil',
    costo: 0
  }
];

const state = {
  step: 1,
  shippingMethods: [...DEFAULT_SHIPPING_METHODS],
  selectedShippingCode: 'SERVIENTREGA',
  completedOrder: null,
  isSubmitting: false
};

function formatCurrency(value) {
  return `$${Number(value || 0).toLocaleString('es-CO')} COP`;
}

function formatDate(isoDate, withTime = false) {
  if (!isoDate) return '—';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('es-CO', withTime
    ? { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }
    : { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}

function getElements() {
  return {
    alertBox: document.querySelector('[data-checkout-alert]'),
    panels: document.querySelectorAll('[data-step-panel]'),
    indicators: document.querySelectorAll('[data-step-indicator]'),
    stepNavBtns: document.querySelectorAll('[data-step-nav]'),
    step1Empty: document.querySelector('[data-step1-empty]'),
    step1Content: document.querySelector('[data-step1-content]'),
    step1Items: document.querySelector('[data-step1-items]'),
    step1Count: document.querySelector('[data-step1-count]'),
    step1Subtotal: document.querySelector('[data-step1-subtotal]'),
    step1Total: document.querySelector('[data-step1-total]'),
    step1AuthNote: document.querySelector('[data-step1-auth-note]'),
    goStep2Btn: document.querySelector('[data-go-step-2]'),
    backStep1Btn: document.querySelector('[data-back-step-1]'),
    continueShippingBtn: document.querySelector('[data-continue-shipping]'),
    checkoutForm: document.querySelector('[data-checkout-form]'),
    shippingOptions: document.querySelector('[data-shipping-options]'),
    shippingSection: document.getElementById('shippingSection'),
    termsCheckbox: document.getElementById('termsAccepted'),
    submitOrderBtn: document.querySelector('[data-submit-order]'),
    submitOrderLabel: document.querySelector('[data-submit-order-label]'),
    step2Items: document.querySelector('[data-step2-items]'),
    step2Subtotal: document.querySelector('[data-step2-subtotal]'),
    step2ShippingName: document.querySelector('[data-step2-shipping-name]'),
    step2ShippingCost: document.querySelector('[data-step2-shipping-cost]'),
    step2Total: document.querySelector('[data-step2-total]'),
    copyKeyBtn: document.querySelector('[data-copy-key]'),
    copyKeyLabel: document.querySelector('[data-copy-key-label]'),
    nameInput: document.getElementById('co-name'),
    cedulaInput: document.getElementById('co-cedula'),
    phoneInput: document.getElementById('co-phone'),
    emailInput: document.getElementById('co-email'),
    addressInput: document.getElementById('co-address'),
    cityInput: document.getElementById('co-city'),
    deptSelect: document.getElementById('co-dept')
  };
}

function showAlert(els, type, message) {
  if (!els.alertBox) return;
  if (!message) {
    els.alertBox.hidden = true;
    els.alertBox.textContent = '';
    els.alertBox.className = 'tcno-checkout-alert';
    return;
  }
  els.alertBox.hidden = false;
  els.alertBox.textContent = message;
  els.alertBox.className = `tcno-checkout-alert ${type === 'success' ? 'is-success' : 'is-error'}`;
  els.alertBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function getCartSummarySafe() {
  if (window.TcnoCart?.getSummary) {
    const summary = window.TcnoCart.getSummary();
    if (summary && Array.isArray(summary.items) && summary.items.length > 0) {
      return summary;
    }
  }
  try {
    const stored = JSON.parse(localStorage.getItem('tcno_cart') || '[]');
    const items = Array.isArray(stored)
      ? stored.filter((item) => item?.product?.id != null && Number(item.quantity) > 0)
      : [];
    return {
      items,
      count: items.reduce((total, item) => total + Number(item.quantity || 0), 0),
      total: items.reduce((total, item) => total + Number(item.product?.price || 0) * Number(item.quantity || 0), 0)
    };
  } catch {
    return { items: [], count: 0, total: 0 };
  }
}

function getSelectedShipping() {
  return state.shippingMethods.find((m) => m.codigo === state.selectedShippingCode)
    || state.shippingMethods[0];
}

function updateStepper(els, activeStep) {
  state.step = activeStep;

  els.panels.forEach((panel) => {
    const stepNum = Number(panel.dataset.stepPanel);
    panel.hidden = stepNum !== activeStep;
  });

  els.indicators.forEach((indicator) => {
    const stepNum = Number(indicator.dataset.stepIndicator);
    indicator.classList.toggle('is-active', stepNum === activeStep);
    indicator.classList.toggle('is-done', stepNum < activeStep);

    const navBtn = indicator.querySelector('[data-step-nav]');
    if (navBtn) {
      if (stepNum === activeStep) {
        navBtn.setAttribute('aria-current', 'step');
      } else {
        navBtn.removeAttribute('aria-current');
      }
    }
  });

  const step2Btn = document.querySelector('[data-step-nav="2"]');
  if (step2Btn) {
    const summary = getCartSummarySafe();
    step2Btn.disabled = activeStep === 3 || summary.count === 0 || summary.count > MAX_ITEMS || !TcnoAuth.isAuthenticated();
  }

  const step1Btn = document.querySelector('[data-step-nav="1"]');
  if (step1Btn) {
    step1Btn.disabled = activeStep === 3;
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function buildVariantBadges(product) {
  const parts = [];
  if (product.selectedColor) parts.push(`Color: ${product.selectedColor}`);
  const storage = product.storage ?? product.almacenamiento;
  if (storage) parts.push(`Almacenamiento: ${storage}${/^\d+$/.test(String(storage)) ? ' GB' : ''}`);
  if (product.ram) parts.push(`RAM: ${product.ram} GB`);
  if (product.display ?? product.pantalla) parts.push(`Pantalla: ${product.display ?? product.pantalla}`);
  return parts.join(' · ');
}

function renderStep1(els) {
  const summary = getCartSummarySafe();
  const hasItems = summary.items.length > 0;

  if (els.step1Empty) els.step1Empty.hidden = hasItems;
  if (els.step1Content) els.step1Content.hidden = !hasItems;

  if (els.step1AuthNote) {
    els.step1AuthNote.hidden = TcnoAuth.isAuthenticated();
  }

  if (!hasItems || !els.step1Items) return;

  els.step1Items.replaceChildren();

  summary.items.forEach(({ product, quantity }) => {
    const row = document.createElement('article');
    row.className = 'tcno-checkout-item';

    const img = document.createElement('img');
    img.src = product.image || '../assets/images/movil.png';
    img.alt = product.name;
    img.className = 'tcno-checkout-item__img';

    const info = document.createElement('div');
    info.className = 'tcno-checkout-item__info';

    const title = document.createElement('h3');
    title.textContent = product.name;

    const meta = document.createElement('p');
    meta.className = 'tcno-checkout-item__meta';
    meta.textContent = buildVariantBadges(product) || 'Smartphone tcnocenter';

    const unitPrice = document.createElement('p');
    unitPrice.className = 'tcno-checkout-item__unit';
    unitPrice.textContent = `Precio unitario: ${formatCurrency(product.price)}`;

    info.append(title, meta, unitPrice);

    const actions = document.createElement('div');
    actions.className = 'tcno-checkout-item__actions';

    const qtyBox = document.createElement('div');
    qtyBox.className = 'tcno-qty-box';

    const decBtn = document.createElement('button');
    decBtn.type = 'button';
    decBtn.textContent = '−';
    decBtn.setAttribute('aria-label', `Disminuir cantidad de ${product.name}`);
    decBtn.addEventListener('click', () => {
      if (quantity <= 1) {
        void window.TcnoCart?.confirmRemoval(product.id);
      } else {
        window.TcnoCart?.updateQuantity(product.id, quantity - 1);
      }
    });

    const qtyText = document.createElement('span');
    qtyText.textContent = String(quantity);

    const incBtn = document.createElement('button');
    incBtn.type = 'button';
    incBtn.textContent = '+';
    incBtn.disabled = summary.count >= MAX_ITEMS;
    incBtn.setAttribute('aria-label', `Aumentar cantidad de ${product.name}`);
    incBtn.addEventListener('click', () => {
      const ok = window.TcnoCart?.updateQuantity(product.id, quantity + 1);
      if (!ok) {
        showAlert(els, 'error', `Solo puedes llevar máximo ${MAX_ITEMS} unidades por pedido.`);
      }
    });

    qtyBox.append(decBtn, qtyText, incBtn);

    const lineSubtotal = document.createElement('strong');
    lineSubtotal.className = 'tcno-checkout-item__subtotal';
    lineSubtotal.textContent = formatCurrency(product.price * quantity);

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'tcno-checkout-remove';
    removeBtn.innerHTML = '<i class="bi bi-trash" aria-hidden="true"></i> Quitar';
    removeBtn.addEventListener('click', () => {
      void window.TcnoCart?.confirmRemoval(product.id);
    });

    actions.append(qtyBox, lineSubtotal, removeBtn);
    row.append(img, info, actions);
    els.step1Items.append(row);
  });

  if (els.step1Count) els.step1Count.textContent = String(summary.count);
  if (els.step1Subtotal) els.step1Subtotal.textContent = formatCurrency(summary.total);
  if (els.step1Total) els.step1Total.textContent = formatCurrency(summary.total);

  if (els.goStep2Btn) {
    els.goStep2Btn.disabled = summary.count === 0 || summary.count > MAX_ITEMS;
  }
}

function renderShippingOptions(els) {
  if (!els.shippingOptions) return;
  els.shippingOptions.replaceChildren();

  state.shippingMethods.forEach((method) => {
    const label = document.createElement('label');
    const isChecked = method.codigo === state.selectedShippingCode;
    label.className = `tcno-shipping-option ${isChecked ? 'is-selected' : ''}`;

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'transportadora';
    radio.value = method.codigo;
    radio.checked = isChecked;
    radio.addEventListener('change', () => {
      state.selectedShippingCode = method.codigo;
      renderShippingOptions(els);
      renderStep2Summary(els);
    });

    const body = document.createElement('div');
    body.className = 'tcno-shipping-option__body';
    const nameEl = document.createElement('strong');
    nameEl.textContent = method.nombre;
    const etaEl = document.createElement('small');
    etaEl.textContent = `Tiempo estimado: ${method.tiempoEstimado}`;
    body.append(nameEl, etaEl);

    const costEl = document.createElement('span');
    costEl.className = 'tcno-shipping-option__cost';
    costEl.textContent = Number(method.costo) === 0 ? 'Gratis' : formatCurrency(method.costo);

    label.append(radio, body, costEl);
    els.shippingOptions.append(label);
  });
}

function renderStep2Summary(els) {
  const summary = getCartSummarySafe();
  const shipping = getSelectedShipping();
  const total = summary.total + Number(shipping?.costo || 0);

  if (els.step2Items) {
    els.step2Items.replaceChildren();
    summary.items.forEach(({ product, quantity }) => {
      const li = document.createElement('li');
      const left = document.createElement('span');
      const variantLabel = product.selectedColor ? ` (${product.selectedColor})` : '';
      left.textContent = `${product.name}${variantLabel} × ${quantity}`;
      const right = document.createElement('strong');
      right.textContent = formatCurrency(product.price * quantity);
      li.append(left, right);
      els.step2Items.append(li);
    });
  }

  if (els.step2Subtotal) els.step2Subtotal.textContent = formatCurrency(summary.total);
  if (els.step2ShippingName) els.step2ShippingName.textContent = shipping?.nombre || 'ServiEntrega';
  if (els.step2ShippingCost) {
    els.step2ShippingCost.textContent = Number(shipping?.costo || 0) === 0
      ? '$0 COP'
      : formatCurrency(shipping.costo);
  }
  if (els.step2Total) els.step2Total.textContent = formatCurrency(total);
}

function clearFormErrors(form) {
  form?.querySelectorAll('[data-error-for]').forEach((el) => {
    el.textContent = '';
  });
}

function renderFormErrors(form, errors = {}) {
  clearFormErrors(form);
  Object.entries(errors).forEach(([field, msg]) => {
    const el = form?.querySelector(`[data-error-for="${field}"]`);
    if (el) el.textContent = msg;
  });
}

function validateBillingFields(els) {
  const errors = {};
  const nombreDestinatario = String(els.nameInput?.value || '').trim();
  const cedula = String(els.cedulaInput?.value || '').trim();
  const telefonoContacto = String(els.phoneInput?.value || '').trim();
  const correoContacto = TcnoAuth.normalizeEmail(els.emailInput?.value);
  const direccionEnvio = String(els.addressInput?.value || '').trim();
  const ciudad = String(els.cityInput?.value || '').trim();
  const departamento = String(els.deptSelect?.value || '').trim();

  if (nombreDestinatario.length < 3 || nombreDestinatario.length > 255) {
    errors.nombreDestinatario = 'Ingresa tu nombre completo (mínimo 3 caracteres).';
  }
  if (cedula.length < 5 || cedula.length > 40) {
    errors.cedula = 'Ingresa un número de cédula o documento válido.';
  }
  if (!/^[+0-9()\s-]{7,25}$/.test(telefonoContacto)) {
    errors.telefonoContacto = 'Ingresa un teléfono válido (7 a 25 caracteres).';
  }
  if (!correoContacto || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correoContacto)) {
    errors.correoContacto = 'Ingresa un correo electrónico válido.';
  }
  if (direccionEnvio.length < 5 || direccionEnvio.length > 255) {
    errors.direccionEnvio = 'Ingresa la dirección completa de entrega.';
  }
  if (ciudad.length < 2 || ciudad.length > 100) {
    errors.ciudad = 'Ingresa el municipio o ciudad.';
  }
  if (!departamento) {
    errors.departamento = 'Selecciona un departamento.';
  }

  return {
    errors,
    data: {
      nombreDestinatario,
      cedula,
      telefonoContacto,
      correoContacto,
      direccionEnvio,
      ciudad,
      departamento
    }
  };
}

function saveDraft(els) {
  try {
    sessionStorage.setItem(CHECKOUT_DRAFT_KEY, JSON.stringify({
      nombreDestinatario: els.nameInput?.value || '',
      cedula: els.cedulaInput?.value || '',
      telefonoContacto: els.phoneInput?.value || '',
      correoContacto: els.emailInput?.value || '',
      direccionEnvio: els.addressInput?.value || '',
      ciudad: els.cityInput?.value || '',
      departamento: els.deptSelect?.value || '',
      transportadora: state.selectedShippingCode
    }));
  } catch {
    // Ignorar si sessionStorage no está disponible
  }
}

async function prefillUserProfile(els) {
  let draft = null;
  try {
    draft = JSON.parse(sessionStorage.getItem(CHECKOUT_DRAFT_KEY) || 'null');
  } catch {
    draft = null;
  }

  let user = TcnoAuth.getCurrentUser();
  if (TcnoAuth.isAuthenticated()) {
    try {
      user = await TcnoAuth.fetchProfile();
    } catch {
      // Usar caché local si falla la sincronización puntual
    }
  }

  if (els.nameInput && !els.nameInput.value) {
    els.nameInput.value = draft?.nombreDestinatario || user?.nombreCompleto || '';
  }
  if (els.emailInput && !els.emailInput.value) {
    els.emailInput.value = draft?.correoContacto || user?.correoElectronico || '';
  }
  if (els.phoneInput && !els.phoneInput.value) {
    els.phoneInput.value = draft?.telefonoContacto || user?.telefono || '';
  }
  if (els.cedulaInput && draft?.cedula) els.cedulaInput.value = draft.cedula;
  if (els.addressInput && draft?.direccionEnvio) els.addressInput.value = draft.direccionEnvio;
  if (els.cityInput && draft?.ciudad) els.cityInput.value = draft.ciudad;
  if (els.deptSelect && draft?.departamento) els.deptSelect.value = draft.departamento;
  if (draft?.transportadora) {
    state.selectedShippingCode = draft.transportadora;
    renderShippingOptions(els);
    renderStep2Summary(els);
  }
}

async function loadShippingMethods(els) {
  try {
    const response = await fetch(`${TcnoAuth.getApiBaseUrl()}/api/v1/pedidos/metodos-envio`, {
      headers: { Accept: 'application/json' }
    });
    if (!response.ok) return;
    const data = await response.json();
    if (Array.isArray(data) && data.length > 0) {
      state.shippingMethods = data.map((item) => ({
        codigo: item.codigo,
        nombre: item.nombre,
        tiempoEstimado: item.tiempoEstimado,
        costo: Number(item.costo || 0)
      }));
      if (!state.shippingMethods.some((m) => m.codigo === state.selectedShippingCode)) {
        state.selectedShippingCode = state.shippingMethods[0].codigo;
      }
      renderShippingOptions(els);
      renderStep2Summary(els);
    }
  } catch {
    // Mantener tarifas locales de respaldo si falla la red
  }
}

async function apiJson(path, { method = 'GET', body, auth = true } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    const token = TcnoAuth.getToken();
    if (!token) {
      const err = new Error('Tu sesión expiró. Inicia sesión nuevamente.');
      err.status = 401;
      throw err;
    }
    headers.Authorization = `Bearer ${token}`;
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
    }
    const err = new Error(parsed.message);
    err.code = parsed.code;
    err.status = parsed.status;
    err.fieldErrors = parsed.fieldErrors;
    throw err;
  }

  return payload;
}

async function resolveVariantId(product, quantity) {
  if (product.varianteId || product.productoVarianteId) {
    return Number(product.varianteId || product.productoVarianteId);
  }

  let detail = null;
  if (product.id != null) {
    try {
      detail = await apiJson(`/api/v1/productos/${encodeURIComponent(product.id)}`, { auth: false });
    } catch {
      detail = null;
    }
  }

  if (!detail && (product.sku || product.name)) {
    const query = encodeURIComponent(product.sku || product.name);
    const page = await apiJson(`/api/v1/productos?q=${query}`, { auth: false });
    const match = page?.content?.[0];
    if (match?.id) {
      detail = await apiJson(`/api/v1/productos/${match.id}`, { auth: false });
    }
  }

  const variantes = Array.isArray(detail?.variantes) ? detail.variantes : [];
  if (!variantes.length) {
    throw new Error(`No encontramos variantes disponibles para ${product.name}.`);
  }

  const wantedColor = String(product.selectedColor || '').trim().toLowerCase();
  const wantedStorage = Number(product.storage ?? product.almacenamiento ?? 0);

  const available = variantes.filter((v) => v.disponible !== false && Number(v.stock || 0) >= quantity);
  const pool = available.length ? available : variantes;

  const exact = pool.find((v) => {
    const colorName = String(v.color?.nombre || '').trim().toLowerCase();
    const colorMatches = !wantedColor || colorName === wantedColor;
    const storageMatches = !wantedStorage || Number(v.almacenamiento) === wantedStorage;
    return colorMatches && storageMatches;
  });

  if (exact) return exact.idVariante;

  const byColor = wantedColor
    ? pool.find((v) => String(v.color?.nombre || '').trim().toLowerCase() === wantedColor)
    : null;

  return (byColor || pool[0]).idVariante;
}

async function syncCartToBackend(items) {
  try {
    await apiJson('/api/v1/carritos/actual', { method: 'DELETE', auth: true });
  } catch (err) {
    if (err.status !== 404) throw err;
  }

  for (const { product, quantity } of items) {
    const productoVarianteId = await resolveVariantId(product, quantity);
    await apiJson('/api/v1/carritos/actual/items', {
      method: 'POST',
      auth: true,
      body: { productoVarianteId, cantidad: quantity }
    });
  }
}

function renderStep3(order) {
  state.completedOrder = order;

  const setText = (selector, text) => {
    document.querySelectorAll(selector).forEach((el) => {
      el.textContent = text;
    });
  };

  setText('[data-order-number]', `#${order.numeroPedido}`);
  setText('[data-order-number-inline]', `#${order.numeroPedido}`);
  setText('[data-order-date]', formatDate(order.creadoEn));
  setText('[data-order-total]', formatCurrency(order.total));
  setText('[data-order-exact-total]', formatCurrency(order.total));
  setText('[data-order-payment]', order.metodoPago || 'Pago de contado por Billetera Virtual QR');
  setText('[data-order-status-badge]', order.estado || 'PENDIENTE_PAGO');
  setText('[data-order-expiry]', formatDate(order.expiraEn, true));
  setText('[data-order-subtotal]', formatCurrency(order.subtotal));
  setText('[data-order-shipping-name]', order.transportadora || 'ServiEntrega');
  setText('[data-order-shipping-cost]', Number(order.costoEnvio || 0) === 0 ? '$0 COP' : formatCurrency(order.costoEnvio));
  setText('[data-order-cedula]', order.cedula || '—');
  setText('[data-order-final-total]', formatCurrency(order.total));
  setText('[data-order-recipient]', order.nombreDestinatario || '—');
  setText('[data-order-billing-cedula]', order.cedula || '—');
  setText('[data-order-address]', order.direccionEnvio || '—');
  setText('[data-order-location]', [order.ciudad, order.departamento].filter(Boolean).join(', '));
  setText('[data-order-phone]', order.telefonoContacto || '—');
  setText('[data-order-email]', order.correoContacto || order.correoUsuario || '—');

  const tbody = document.querySelector('[data-order-items-body]');
  if (tbody) {
    tbody.replaceChildren();
    (order.items || []).forEach((item) => {
      const tr = document.createElement('tr');

      const tdProduct = document.createElement('td');
      const strong = document.createElement('strong');
      strong.textContent = item.nombreProducto;
      const small = document.createElement('small');
      small.className = 'd-block text-secondary';
      small.textContent = `Color: ${item.color} · ${item.almacenamiento} GB · ${item.ram} GB RAM`;
      tdProduct.append(strong, small);

      const tdQty = document.createElement('td');
      tdQty.className = 'text-center';
      tdQty.textContent = String(item.cantidad);

      const tdSubtotal = document.createElement('td');
      tdSubtotal.className = 'text-end fw-semibold';
      tdSubtotal.textContent = formatCurrency(item.subtotal);

      tr.append(tdProduct, tdQty, tdSubtotal);
      tbody.append(tr);
    });
  }

  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    lucide.createIcons();
  }
}

function redirectToLoginForCheckout() {
  try {
    sessionStorage.setItem('tcno_auth_redirect', './checkout.html?step=2');
  } catch {
    // Continuar con la redirección
  }
  window.location.href = LOGIN_CHECKOUT_URL;
}

function enterStep2(els) {
  const summary = getCartSummarySafe();
  if (summary.count === 0) {
    showAlert(els, 'error', 'Tu carrito está vacío. Agrega un smartphone antes de continuar.');
    updateStepper(els, 1);
    return;
  }
  if (summary.count > MAX_ITEMS) {
    showAlert(els, 'error', `Solo puedes llevar máximo ${MAX_ITEMS} unidades por pedido.`);
    updateStepper(els, 1);
    return;
  }

  if (!TcnoAuth.isAuthenticated()) {
    saveDraft(els);
    redirectToLoginForCheckout();
    return;
  }

  showAlert(els, null, '');
  renderStep2Summary(els);
  void prefillUserProfile(els);
  updateStepper(els, 2);
}

function initCheckout() {
  const els = getElements();
  if (!els.checkoutForm) return;

  renderShippingOptions(els);
  renderStep1(els);
  void loadShippingMethods(els);

  // Escuchar cambios en el carrito en vivo y al terminar la carga de componentes
  const refreshCartView = () => {
    if (state.step === 1) {
      renderStep1(els);
    } else if (state.step === 2) {
      const summary = getCartSummarySafe();
      if (summary.count === 0) {
        updateStepper(els, 1);
        renderStep1(els);
      } else {
        renderStep2Summary(els);
      }
    }
  };

  window.addEventListener('tcno:cart-updated', refreshCartView);
  document.addEventListener('tcno:components-ready', refreshCartView);

  els.goStep2Btn?.addEventListener('click', () => enterStep2(els));
  els.backStep1Btn?.addEventListener('click', () => {
    showAlert(els, null, '');
    renderStep1(els);
    updateStepper(els, 1);
  });

  els.stepNavBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = Number(btn.dataset.stepNav);
      if (target === 1 && state.step !== 3) {
        renderStep1(els);
        updateStepper(els, 1);
      } else if (target === 2 && state.step !== 3) {
        enterStep2(els);
      }
    });
  });

  els.continueShippingBtn?.addEventListener('click', () => {
    const { errors } = validateBillingFields(els);
    renderFormErrors(els.checkoutForm, errors);
    if (Object.keys(errors).length > 0) {
      showAlert(els, 'error', 'Completa correctamente los datos de facturación y envío.');
      return;
    }
    showAlert(els, null, '');
    saveDraft(els);
    els.shippingSection?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  els.termsCheckbox?.addEventListener('change', () => {
    if (els.submitOrderBtn) {
      els.submitOrderBtn.disabled = state.isSubmitting || !els.termsCheckbox.checked;
    }
  });

  els.copyKeyBtn?.addEventListener('click', async () => {
    const key = document.getElementById('digitalKeyCode')?.textContent?.trim() || '@boldtcnocenter';
    try {
      await navigator.clipboard.writeText(key);
      if (els.copyKeyLabel) {
        els.copyKeyLabel.textContent = '¡Llave copiada!';
        window.setTimeout(() => {
          els.copyKeyLabel.textContent = 'Copiar llave';
        }, 2000);
      }
    } catch {
      if (els.copyKeyLabel) els.copyKeyLabel.textContent = key;
    }
  });

  els.checkoutForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (state.isSubmitting) return;

    if (!TcnoAuth.isAuthenticated()) {
      saveDraft(els);
      redirectToLoginForCheckout();
      return;
    }

    const summary = getCartSummarySafe();
    if (summary.count === 0 || summary.count > MAX_ITEMS) {
      showAlert(els, 'error', `Tu carrito debe tener entre 1 y ${MAX_ITEMS} unidades para continuar.`);
      return;
    }

    const { errors, data } = validateBillingFields(els);
    if (!els.termsCheckbox?.checked) {
      errors.terminosAceptados = 'Debes aceptar los Términos y Condiciones para realizar el pedido.';
    }
    renderFormErrors(els.checkoutForm, errors);

    if (Object.keys(errors).length > 0) {
      showAlert(els, 'error', 'Revisa los campos señalados antes de realizar el pedido.');
      return;
    }

    state.isSubmitting = true;
    if (els.submitOrderBtn) els.submitOrderBtn.disabled = true;
    if (els.submitOrderLabel) els.submitOrderLabel.textContent = 'Procesando pedido...';
    showAlert(els, null, '');

    try {
      await syncCartToBackend(summary.items);

      const order = await apiJson('/api/v1/pedidos', {
        method: 'POST',
        auth: true,
        body: {
          ...data,
          transportadora: state.selectedShippingCode,
          terminosAceptados: true
        }
      });

      try {
        sessionStorage.setItem(LAST_ORDER_STORAGE_KEY, JSON.stringify(order));
        sessionStorage.removeItem(CHECKOUT_DRAFT_KEY);
      } catch {
        // Ignorar si sessionStorage no está disponible
      }

      window.TcnoCart?.clear();
      renderStep3(order);
      updateStepper(els, 3);
    } catch (error) {
      if (error.status === 401) {
        saveDraft(els);
        redirectToLoginForCheckout();
        return;
      }
      renderFormErrors(els.checkoutForm, error.fieldErrors || {});
      showAlert(els, 'error', error.message || 'No pudimos registrar tu pedido. Intenta de nuevo.');
    } finally {
      state.isSubmitting = false;
      if (els.submitOrderBtn) {
        els.submitOrderBtn.disabled = !els.termsCheckbox?.checked;
      }
      if (els.submitOrderLabel) els.submitOrderLabel.textContent = 'Realizar el pedido';
    }
  });

  // Manejo de parámetros ?step=2 o ?step=3
  const params = new URLSearchParams(window.location.search);
  const requestedStep = Number(params.get('step'));
  if (requestedStep === 2) {
    enterStep2(els);
  } else if (requestedStep === 3) {
    try {
      const savedOrder = JSON.parse(sessionStorage.getItem(LAST_ORDER_STORAGE_KEY) || 'null');
      if (savedOrder?.numeroPedido) {
        renderStep3(savedOrder);
        updateStepper(els, 3);
      }
    } catch {
      updateStepper(els, 1);
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initCheckout);
} else {
  initCheckout();
}
