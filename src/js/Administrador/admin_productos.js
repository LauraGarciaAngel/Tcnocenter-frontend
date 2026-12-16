// ============================================================================
// Administración de productos conectada a /api/v1/admin/productos.
// Cada variante (color, almacenamiento, RAM, precio y stock) se guarda en API.
// ============================================================================

import TcnoAuth, { LOGOUT_NOTICE_KEY } from '../auth.js';
import {
  cargarMaestros,
  cargarProductosAdmin,
  obtenerProductoAdmin,
  guardarProductoAdmin,
  cambiarEstadoProductoAdmin,
  eliminarProductoAdmin,
  OPCIONES
} from './productos.js?v=20261215-05';

const PAGE_SIZE = 6;
const LOW_STOCK_LIMIT = 10;
const LOGIN_URL = '../index.html?auth=login&reason=admin';

const state = {
  products: [],
  search: '',
  publication: '',
  inventory: '',
  brand: '',
  sortBy: '',
  sortDirection: 'asc',
  page: 1,
  selected: new Set(),
  pageIds: [],
  editingId: null,
  formVariants: [],
  activeMenuId: null,
  activeMenuButton: null,
  confirmResolve: null,
  previousFocus: null
};

const el = {
  main: document.getElementById('mainContent'),
  btnAdd: document.getElementById('btnAdd'),
  kpiTotal: document.getElementById('kpiTotal'),
  kpiNew: document.getElementById('kpiNew'),
  kpiAvailable: document.getElementById('kpiAvail'),
  kpiAvailablePct: document.getElementById('kpiAvailPct'),
  kpiAvailableRing: document.getElementById('kpiAvailRing'),
  kpiLow: document.getElementById('kpiLow'),
  kpiOut: document.getElementById('kpiOut'),
  kpiOutPct: document.getElementById('kpiOutPct'),
  search: document.getElementById('fSearch'),
  publication: document.getElementById('fPublish'),
  inventory: document.getElementById('fStock'),
  brandFilter: document.getElementById('fBrand'),
  btnClear: document.getElementById('btnClear'),
  alert: document.getElementById('productsAlert'),
  drawerAlert: document.getElementById('drawerAlert'),
  tbody: document.getElementById('tbody'),
  counter: document.getElementById('counter'),
  pager: document.getElementById('pager'),
  sortButtons: document.querySelectorAll('.tca-sort'),
  selectAll: document.getElementById('chkAll'),
  bulkBar: document.getElementById('bulkBar'),
  bulkCount: document.getElementById('bulkCount'),
  clearSelection: document.getElementById('btnBulkClear'),
  bulkDelete: document.getElementById('btnBulkDelete'),
  rowMenu: document.getElementById('rowMenu'),
  drawer: document.getElementById('drawer'),
  scrim: document.getElementById('scrim'),
  closeButtons: document.querySelectorAll('[data-close]'),
  form: document.getElementById('form'),
  drawerTitle: document.getElementById('drawerTitle'),
  drawerSub: document.getElementById('drawerSub'),
  btnSave: document.getElementById('btnSave'),
  name: document.getElementById('pName'),
  model: document.getElementById('pModel'),
  sku: document.getElementById('pSku'),
  brand: document.getElementById('pBrand'),
  category: document.getElementById('pCategory'),
  tag: document.getElementById('pBadge'),
  display: document.getElementById('pDisplay'),
  camera: document.getElementById('pCamera'),
  os: document.getElementById('pOs'),
  description: document.getElementById('pDescription'),
  image: document.getElementById('pImage'),
  preview: document.getElementById('preview'),
  uploadEmpty: document.getElementById('uploadEmpty'),
  variants: document.getElementById('variantsEditor'),
  addVariant: document.getElementById('btnAddVariant'),
  active: document.getElementById('pActive'),
  stateText: document.getElementById('stateTxt'),
  dialog: document.getElementById('dialog'),
  dialogTitle: document.getElementById('dialogTitle'),
  dialogMessage: document.getElementById('dialogMsg'),
  dialogItem: document.getElementById('dialogItem'),
  dialogOkText: document.getElementById('dialogOkText'),
  dialogCancel: document.getElementById('dialogCancel'),
  dialogOk: document.getElementById('dialogOk')
};

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

const money = (value) => new Intl.NumberFormat('es-CO', {
  style: 'currency', currency: 'COP', maximumFractionDigits: 0
}).format(Number(value) || 0);

const percent = (value) => `${new Intl.NumberFormat('es-CO', {
  minimumFractionDigits: 1, maximumFractionDigits: 1
}).format(Number(value) || 0)}%`;

const formatStorage = (value) => Number(value) >= 1024
  ? `${Number(value) / 1024} TB`
  : `${value} GB`;

function ensureAdminAccess() {
  if (!TcnoAuth.isAuthenticated()) {
    try {
      sessionStorage.setItem('tcno_auth_redirect', window.location.pathname + window.location.search);
    } catch { /* El navegador puede bloquear sessionStorage. */ }
    window.location.replace(LOGIN_URL);
    return false;
  }

  if (TcnoAuth.getCurrentUser()?.rol?.toLowerCase() !== 'admin') {
    try {
      sessionStorage.setItem(LOGOUT_NOTICE_KEY, 'Esta sección es exclusiva para administradores.');
    } catch { /* El aviso no debe impedir la redirección. */ }
    window.location.replace('../index.html');
    return false;
  }
  return true;
}

function mostrarAlerta(message, type = 'danger', target = el.alert) {
  if (!target) return;
  target.className = `alert alert-${type} tca-alert`;
  target.textContent = message;
  target.hidden = !message;
}

function mensajeError(error) {
  const detalles = Object.entries(error?.fieldErrors || {})
    .map(([field, message]) => `${field}: ${message}`);
  return [error?.message || 'No se pudo completar la operación.', ...detalles].join(' ');
}

function handleApiError(error, inDrawer = false) {
  mostrarAlerta(mensajeError(error), 'danger', inDrawer ? el.drawerAlert : el.alert);
  if (error?.status === 401) window.location.replace(LOGIN_URL);
}

function aProductoAdmin(raw) {
  const variantes = Array.isArray(raw?.variantes) ? raw.variantes : [];
  const variantesConPrecio = variantes.filter((v) => v?.precio != null);
  const variantesActivas = variantesConPrecio.filter((v) => v.estado !== false);
  const paraPrecio = variantesActivas.length ? variantesActivas : variantesConPrecio;
  const varianteMenorPrecio = [...paraPrecio].sort((a, b) => Number(a.precio) - Number(b.precio))[0];
  const almacenamientos = [...new Set(variantes.map((v) => Number(v.almacenamiento)).filter((n) => n > 0))]
    .sort((a, b) => a - b);
  const colores = [...new Set(variantes.map((v) => v.color?.nombre).filter(Boolean))];

  return {
    id: Number(raw.id),
    name: raw.nombre || raw.modelo || 'Producto sin nombre',
    model: raw.modelo || '',
    sku: raw.sku || '',
    brand: raw.marca || '',
    category: raw.categoria || '',
    badge: raw.etiqueta || '',
    price: Number(varianteMenorPrecio?.precio || 0),
    oldPrice: varianteMenorPrecio?.precioAnterior == null ? null : Number(varianteMenorPrecio.precioAnterior),
    stock: Number(raw.stockTotal ?? variantes.reduce((sum, v) => sum + (Number(v.stock) || 0), 0)),
    active: raw.estado !== false,
    image: raw.imagenPrincipal || '',
    storage: almacenamientos.map(formatStorage).join(', '),
    colors: colores,
    raw
  };
}

function urlImagen(path) {
  const value = String(path || '').trim();
  if (!value) return '';
  if (/^(https?:|data:|blob:)/i.test(value)) return value;
  if (value.startsWith('/')) return new URL(value, window.location.origin).href;
  return new URL(value, new URL('../', window.location.href)).href;
}

function miniatura(product) {
  const src = urlImagen(product.image);
  return src
    ? `<img class="tca-thumb" src="${esc(src)}" alt="" loading="lazy">`
    : '<span class="tca-thumb tca-thumb--empty"><i class="bi bi-box-seam"></i></span>';
}

function disponibilidad(product) {
  if (product.stock === 0) return { text: 'Agotado', className: 'danger' };
  if (product.stock < LOW_STOCK_LIMIT) return { text: 'Stock bajo', className: 'warning' };
  return { text: 'Disponible', className: 'success' };
}

function claseStock(stock) {
  if (stock === 0) return ' tca-stock--out';
  if (stock < LOW_STOCK_LIMIT) return ' tca-stock--low';
  return '';
}

function renderKpis() {
  const products = state.products;
  const total = products.length;
  const activeWithStock = products.filter((p) => p.active && p.stock > 0).length;
  const low = products.filter((p) => p.stock > 0 && p.stock < LOW_STOCK_LIMIT).length;
  const out = products.filter((p) => p.stock === 0).length;
  const newProducts = products.filter((p) => p.badge.toLowerCase() === 'nuevo').length;
  const activePct = total ? activeWithStock * 100 / total : 0;

  el.kpiTotal.textContent = total;
  el.kpiNew.textContent = `${newProducts} ${newProducts === 1 ? 'nuevo' : 'nuevos'}`;
  el.kpiAvailable.textContent = activeWithStock;
  el.kpiAvailablePct.textContent = percent(activePct);
  el.kpiAvailableRing.style.setProperty('--p', activePct.toFixed(1));
  el.kpiLow.textContent = low;
  el.kpiOut.textContent = out;
  el.kpiOutPct.textContent = percent(total ? out * 100 / total : 0);
}

function renderBrandFilter() {
  const selected = state.brand;
  const brands = [...new Set(state.products.map((p) => p.brand).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'es'));
  el.brandFilter.innerHTML = '<option value="">Todas las marcas</option>' + brands
    .map((brand) => `<option value="${esc(brand)}">${esc(brand)}</option>`).join('');
  if (brands.includes(selected)) el.brandFilter.value = selected;
  else state.brand = '';
}

function filteredProducts() {
  const query = state.search.trim().toLowerCase();
  const filtered = state.products.filter((p) => {
    const matchesText = !query || [p.name, p.model, p.sku, p.brand]
      .some((value) => String(value || '').toLowerCase().includes(query));
    const matchesStatus = !state.publication ||
      (state.publication === 'publicado' && p.active) ||
      (state.publication === 'borrador' && !p.active);
    let matchesStock = true;
    if (state.inventory === 'disponible') matchesStock = p.stock >= LOW_STOCK_LIMIT;
    if (state.inventory === 'bajo') matchesStock = p.stock > 0 && p.stock < LOW_STOCK_LIMIT;
    if (state.inventory === 'agotado') matchesStock = p.stock === 0;
    return matchesText && matchesStatus && matchesStock && (!state.brand || p.brand === state.brand);
  });

  if (!state.sortBy) return filtered;
  const direction = state.sortDirection === 'asc' ? 1 : -1;
  const field = { name: 'name', brand: 'brand', price: 'price', stock: 'stock' }[state.sortBy];
  return [...filtered].sort((a, b) => {
    const first = a[field];
    const second = b[field];
    const compare = typeof first === 'number'
      ? first - second
      : String(first || '').localeCompare(String(second || ''), 'es');
    return compare * direction;
  });
}

function productRow(product) {
  const availability = disponibilidad(product);
  const selected = state.selected.has(product.id);
  const meta = [product.sku || product.model, product.storage].filter(Boolean).join(' | ');
  const discounted = product.oldPrice && product.oldPrice > product.price;
  return `<tr class="${selected ? 'is-selected' : ''}">
    <td class="tca-col-check"><input type="checkbox" class="tca-check js-row-check" data-id="${product.id}" ${selected ? 'checked' : ''} aria-label="Seleccionar ${esc(product.name)}"></td>
    <td><div class="tca-product">${miniatura(product)}<div class="tca-product__info">
      <span class="tca-product__name" title="${esc(product.name)}">${esc(product.name)}</span>
      ${meta ? `<span class="tca-product__meta"><span class="tca-product__model">${esc(meta)}</span></span>` : ''}
    </div></div></td>
    <td>${esc(product.brand)}</td>
    <td><span class="tca-price">${money(product.price)}</span>${discounted ? `<span class="tca-price__old">${money(product.oldPrice)}</span>` : ''}</td>
    <td class="text-center"><span class="tca-stock${claseStock(product.stock)}">${product.stock}</span></td>
    <td class="text-center"><span class="tca-badge tca-badge--${availability.className}">${availability.text}</span></td>
    <td class="text-center"><label class="tca-switch tca-switch--sm" title="${product.active ? 'Publicado' : 'No publicado'}">
      <input type="checkbox" class="js-publish" data-id="${product.id}" ${product.active ? 'checked' : ''} role="switch" aria-label="Publicar ${esc(product.name)} en la tienda"><span></span>
    </label></td>
    <td class="text-center"><span class="tca-actions">
      <button type="button" class="tca-icon-btn tca-icon-btn--outline btn-edit" data-id="${product.id}" title="Editar" aria-label="Editar ${esc(product.name)}"><i class="bi bi-pencil"></i></button>
      <button type="button" class="tca-icon-btn tca-icon-btn--outline btn-more" data-id="${product.id}" title="Más acciones" aria-label="Más acciones para ${esc(product.name)}" aria-haspopup="menu" aria-expanded="false"><i class="bi bi-three-dots"></i></button>
    </span></td>
  </tr>`;
}

function visiblePages(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);
  const pages = [...new Set([1, total, current - 1, current, current + 1])]
    .filter((page) => page > 0 && page <= total).sort((a, b) => a - b);
  return pages.flatMap((page, index) => index && page - pages[index - 1] > 1 ? ['…', page] : [page]);
}

function renderPager(totalPages) {
  if (totalPages <= 1) {
    el.pager.innerHTML = '';
    return;
  }
  const numbers = visiblePages(state.page, totalPages).map((page) => page === '…'
    ? '<li><span class="tca-page tca-page--gap" aria-hidden="true">…</span></li>'
    : `<li><button type="button" class="tca-page${page === state.page ? ' is-active' : ''}" data-page="${page}" ${page === state.page ? 'aria-current="page"' : ''}>${page}</button></li>`
  ).join('');
  el.pager.innerHTML = `<li><button type="button" class="tca-page" data-page="${state.page - 1}" ${state.page === 1 ? 'disabled' : ''} aria-label="Página anterior"><i class="bi bi-chevron-left"></i></button></li>${numbers}<li><button type="button" class="tca-page" data-page="${state.page + 1}" ${state.page === totalPages ? 'disabled' : ''} aria-label="Página siguiente"><i class="bi bi-chevron-right"></i></button></li>`;
}

function renderTable() {
  const filtered = filteredProducts();
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  state.page = Math.min(state.page, pages);
  const start = (state.page - 1) * PAGE_SIZE;
  const visible = filtered.slice(start, start + PAGE_SIZE);
  state.pageIds = visible.map((p) => p.id);
  el.tbody.innerHTML = visible.length
    ? visible.map(productRow).join('')
    : '<tr><td colspan="8" class="tca-table__empty">No se encontraron productos.</td></tr>';
  el.counter.textContent = `Mostrando ${filtered.length ? start + 1 : 0} – ${Math.min(start + PAGE_SIZE, filtered.length)} de ${filtered.length} productos`;
  renderPager(pages);
  updateSelectionUi();
  el.btnClear.disabled = !state.search && !state.publication && !state.inventory && !state.brand;
  el.sortButtons.forEach((button) => {
    const active = button.dataset.sort === state.sortBy;
    button.classList.toggle('is-active', active);
    button.closest('th')?.setAttribute('aria-sort', active ? (state.sortDirection === 'asc' ? 'ascending' : 'descending') : 'none');
    const icon = button.querySelector('i');
    if (icon) icon.className = `bi ${active ? (state.sortDirection === 'asc' ? 'bi-arrow-up' : 'bi-arrow-down') : 'bi-arrow-down-up'}`;
  });
}

function updateSelectionUi() {
  const selectedOnPage = state.pageIds.filter((id) => state.selected.has(id)).length;
  el.selectAll.checked = state.pageIds.length > 0 && selectedOnPage === state.pageIds.length;
  el.selectAll.indeterminate = selectedOnPage > 0 && selectedOnPage < state.pageIds.length;
  el.bulkBar.hidden = state.selected.size === 0;
  el.bulkCount.textContent = `${state.selected.size} ${state.selected.size === 1 ? 'seleccionado' : 'seleccionados'}`;
}

function render() {
  renderKpis();
  renderBrandFilter();
  renderTable();
}

function fillMasterSelect(select, items, emptyLabel, selectedValue = '') {
  select.innerHTML = `<option value="">${esc(emptyLabel)}</option>` + items
    .filter((item) => item?.id != null && item?.nombre)
    .map((item) => `<option value="${Number(item.id)}">${esc(item.nombre)}</option>`).join('');
  select.value = selectedValue == null ? '' : String(selectedValue);
}

function renderVariantEditor() {
  if (!state.formVariants.length) {
    el.variants.innerHTML = '<p class="form-text">Agrega al menos una variante para definir color, memoria, precio y stock.</p>';
    return;
  }

  const colorOptions = OPCIONES.coloresDetalle.map((color) =>
    `<option value="${Number(color.idColor)}">${esc(color.nombre)}</option>`).join('');
  el.variants.innerHTML = state.formVariants.map((variant, index) => {
    const colorId = variant.color?.idColor ?? variant.idColor ?? '';
    return `<fieldset class="border rounded p-3 mb-3 js-variant-row" data-index="${index}">
      <div class="d-flex justify-content-between align-items-center mb-2">
        <strong>Variante ${index + 1}</strong>
        <button type="button" class="tca-icon-btn tca-icon-btn--outline js-remove-variant" aria-label="Quitar variante ${index + 1}" title="Quitar variante"><i class="bi bi-trash"></i></button>
      </div>
      <input type="hidden" data-field="idVariante" value="${variant.idVariante ?? variant.id ?? ''}">
      <div class="tca-field__row">
        <label class="tca-field">Color<select class="form-control tca-input" data-field="idColor" required><option value="">Selecciona</option>${colorOptions}</select></label>
        <label class="tca-field">Almacenamiento (GB)<input class="form-control tca-input" data-field="almacenamiento" type="number" min="1" step="1" value="${esc(variant.almacenamiento ?? '')}" required></label>
      </div>
      <div class="tca-field__row">
        <label class="tca-field">RAM (GB)<input class="form-control tca-input" data-field="ram" type="number" min="1" step="1" value="${esc(variant.ram ?? '')}" required></label>
        <label class="tca-field">SKU de variante<input class="form-control tca-input" data-field="skuVariante" maxlength="100" value="${esc(variant.skuVariante ?? '')}" placeholder="Opcional"></label>
      </div>
      <div class="tca-field__row">
        <label class="tca-field">Precio (COP)<input class="form-control tca-input" data-field="precio" type="number" min="1" step="1" value="${esc(variant.precio ?? '')}" required></label>
        <label class="tca-field">Precio anterior (COP)<input class="form-control tca-input" data-field="precioAnterior" type="number" min="0" step="1" value="${esc(variant.precioAnterior ?? '')}" placeholder="Opcional"></label>
      </div>
      <div class="tca-field__row">
        <label class="tca-field">Stock<input class="form-control tca-input" data-field="stock" type="number" min="0" step="1" value="${esc(variant.stock ?? 0)}" required></label>
        <label class="tca-field">Estado<span class="d-block mt-2"><input type="checkbox" data-field="estado" ${variant.estado !== false ? 'checked' : ''}> Activa</span></label>
      </div>
    </fieldset>`;
  }).join('');

  el.variants.querySelectorAll('[data-field="idColor"]').forEach((select, index) => {
    const idColor = state.formVariants[index]?.color?.idColor ?? state.formVariants[index]?.idColor;
    select.value = idColor == null ? '' : String(idColor);
  });
}

function nuevaVariante() {
  const primerColor = OPCIONES.coloresDetalle[0];
  return {
    idVariante: null,
    idColor: primerColor?.idColor ?? '',
    almacenamiento: '',
    ram: '',
    skuVariante: '',
    precio: '',
    precioAnterior: '',
    stock: 0,
    estado: true
  };
}

function capturarVariantesDelEditor() {
  const rows = [...el.variants.querySelectorAll('.js-variant-row')];
  state.formVariants = rows.map((row) => {
    const value = (field) => row.querySelector(`[data-field="${field}"]`);
    return {
      idVariante: value('idVariante').value || null,
      idColor: value('idColor').value,
      almacenamiento: value('almacenamiento').value,
      ram: value('ram').value,
      skuVariante: value('skuVariante').value,
      precio: value('precio').value,
      precioAnterior: value('precioAnterior').value,
      stock: value('stock').value,
      estado: value('estado').checked
    };
  });
}

function actualizarEstadoLabel() {
  el.stateText.textContent = el.active.checked ? 'Activo' : 'Inactivo';
}

function actualizarVistaPrevia() {
  const src = urlImagen(el.image.value);
  if (src) {
    el.preview.src = src;
    el.preview.hidden = false;
    el.uploadEmpty.hidden = true;
  } else {
    el.preview.removeAttribute('src');
    el.preview.hidden = true;
    el.uploadEmpty.hidden = false;
  }
}

function abrirDrawer(raw = null, { duplicate = false } = {}) {
  state.previousFocus = document.activeElement;
  state.editingId = raw && !duplicate ? Number(raw.id) : null;
  el.form.reset();
  mostrarAlerta('', 'danger', el.drawerAlert);
  fillMasterSelect(el.brand, OPCIONES.marcasDetalle, 'Selecciona una marca', raw?.marca ? OPCIONES.marcasDetalle.find((m) => m.nombre === raw.marca)?.id : '');
  fillMasterSelect(el.category, OPCIONES.categoriasDetalle, 'Selecciona una categoría', raw?.categoria ? OPCIONES.categoriasDetalle.find((c) => c.nombre === raw.categoria)?.id : '');
  fillMasterSelect(el.tag, OPCIONES.etiquetasDetalle, 'Sin etiqueta', raw?.etiqueta ? OPCIONES.etiquetasDetalle.find((t) => t.nombre === raw.etiqueta)?.id : '');

  el.drawerTitle.textContent = state.editingId ? 'Editar producto' : (duplicate ? 'Duplicar producto' : 'Agregar producto');
  el.drawerSub.textContent = 'Los datos y variantes se guardarán en la base de datos.';
  el.name.value = duplicate ? `${raw.nombre || raw.modelo} (copia)` : (raw?.nombre || '');
  el.model.value = raw?.modelo || '';
  el.sku.value = duplicate ? '' : (raw?.sku || '');
  el.display.value = raw?.pantalla || '';
  el.camera.value = raw?.camaraPrincipal ?? '';
  el.os.value = raw?.os || '';
  el.description.value = raw?.descripcion || '';
  el.image.value = raw?.imagenPrincipal || '';
  el.active.checked = duplicate ? false : raw?.estado !== false;
  state.formVariants = (raw?.variantes || []).map((variant) => ({
    ...variant,
    idVariante: duplicate ? null : variant.idVariante,
    skuVariante: duplicate ? '' : variant.skuVariante
  }));
  if (!state.formVariants.length) state.formVariants = [nuevaVariante()];
  renderVariantEditor();
  actualizarEstadoLabel();
  actualizarVistaPrevia();
  el.drawer.setAttribute('aria-hidden', 'false');
  el.drawer.classList.add('is-open');
  el.scrim?.classList.add('is-open');
  el.name.focus();
}

function cerrarDrawer() {
  el.drawer.setAttribute('aria-hidden', 'true');
  el.drawer.classList.remove('is-open');
  el.scrim?.classList.remove('is-open');
  el.form.reset();
  mostrarAlerta('', 'danger', el.drawerAlert);
  state.editingId = null;
  state.formVariants = [];
  actualizarVistaPrevia();
  if (state.previousFocus?.focus) state.previousFocus.focus();
}

function renderDialogItem(product) {
  return `${miniatura(product)}<div class="tca-dialog__item-info"><strong>${esc(product.name)}</strong><small>${esc([product.brand, product.sku || product.model].filter(Boolean).join(' · '))}</small></div>`;
}

function confirmar({ title, message, product = null, okText = 'Sí, eliminar' }) {
  el.dialogTitle.textContent = title;
  el.dialogMessage.textContent = message;
  el.dialogOkText.textContent = okText;
  el.dialogItem.innerHTML = product ? renderDialogItem(product) : '';
  el.dialogItem.hidden = !product;
  el.dialog.setAttribute('aria-hidden', 'false');
  el.dialog.classList.add('is-open');
  el.dialogCancel.focus();
  return new Promise((resolve) => { state.confirmResolve = resolve; });
}

function cerrarDialogo(confirmado) {
  if (!state.confirmResolve) return;
  const resolve = state.confirmResolve;
  state.confirmResolve = null;
  el.dialog.classList.remove('is-open');
  el.dialog.setAttribute('aria-hidden', 'true');
  resolve(confirmado);
}

async function recargarProductos() {
  state.products = (await cargarProductosAdmin({ size: 100 })).map(aProductoAdmin);
  const validIds = new Set(state.products.map((p) => p.id));
  state.selected = new Set([...state.selected].filter((id) => validIds.has(id)));
  render();
}

async function editarProducto(id) {
  try {
    mostrarAlerta('');
    const raw = await obtenerProductoAdmin(id);
    abrirDrawer(raw);
  } catch (error) {
    handleApiError(error);
  }
}

function payloadDesdeFormulario() {
  const variants = [...el.variants.querySelectorAll('.js-variant-row')].map((row) => {
    const value = (field) => row.querySelector(`[data-field="${field}"]`);
    const previousPrice = value('precioAnterior').value.trim();
    const variantId = value('idVariante').value;
    return {
      id: variantId ? Number(variantId) : null,
      idColor: Number(value('idColor').value),
      almacenamiento: Number(value('almacenamiento').value),
      ram: Number(value('ram').value),
      skuVariante: value('skuVariante').value.trim() || null,
      precio: Number(value('precio').value),
      precioAnterior: previousPrice ? Number(previousPrice) : null,
      stock: Number(value('stock').value),
      estado: value('estado').checked
    };
  });

  return {
    idMarca: Number(el.brand.value),
    idEtiqueta: el.tag.value ? Number(el.tag.value) : null,
    idCategoria: Number(el.category.value),
    nombre: el.name.value.trim(),
    modelo: el.model.value.trim(),
    sku: el.sku.value.trim() || null,
    descripcion: el.description.value.trim() || null,
    camara: el.camera.value ? Number(el.camera.value) : null,
    os: el.os.value.trim() || null,
    pantalla: el.display.value.trim() || null,
    productoUrl: el.image.value.trim() || null,
    estado: el.active.checked,
    variantes: variants
  };
}

async function guardarFormulario(event) {
  event.preventDefault();
  mostrarAlerta('', 'danger', el.drawerAlert);
  if (!el.form.checkValidity()) {
    el.form.reportValidity();
    return;
  }
  if (!el.variants.querySelector('.js-variant-row')) {
    mostrarAlerta('Agrega por lo menos una variante al producto.', 'danger', el.drawerAlert);
    return;
  }

  const payload = payloadDesdeFormulario();
  el.btnSave.disabled = true;
  el.btnSave.textContent = 'Guardando…';
  try {
    await guardarProductoAdmin(state.editingId, payload);
    cerrarDrawer();
    await recargarProductos();
    mostrarAlerta('Producto guardado correctamente en la base de datos.', 'success');
  } catch (error) {
    handleApiError(error, true);
  } finally {
    el.btnSave.disabled = false;
    el.btnSave.textContent = 'Guardar producto';
  }
}

async function eliminarProducto(id) {
  const product = state.products.find((item) => item.id === id);
  if (!product || !await confirmar({
    title: '¿Eliminar producto?',
    message: 'El backend lo eliminará o desactivará si existe historial asociado.',
    product
  })) return;

  try {
    await eliminarProductoAdmin(id);
    state.selected.delete(id);
    await recargarProductos();
    mostrarAlerta('Producto eliminado o desactivado correctamente.', 'success');
  } catch (error) {
    handleApiError(error);
  }
}

async function eliminarSeleccion() {
  const ids = [...state.selected];
  if (!ids.length || !await confirmar({
    title: `¿Eliminar ${ids.length} productos?`,
    message: 'Se eliminarán o desactivarán desde la base de datos.'
  })) return;

  let eliminados = 0;
  let errorFinal = null;
  for (const id of ids) {
    try {
      await eliminarProductoAdmin(id);
      eliminados += 1;
    } catch (error) {
      errorFinal = error;
      break;
    }
  }
  state.selected.clear();
  try { await recargarProductos(); } catch (error) { errorFinal = error; }
  if (errorFinal) mostrarAlerta(`Se procesaron ${eliminados} productos. ${mensajeError(errorFinal)}`);
  else mostrarAlerta(`Se procesaron ${eliminados} productos correctamente.`, 'success');
}

function abrirMenu(button) {
  cerrarMenu();
  const id = Number(button.dataset.id);
  state.activeMenuId = id;
  state.activeMenuButton = button;
  button.setAttribute('aria-expanded', 'true');
  el.rowMenu.hidden = false;
  const rect = button.getBoundingClientRect();
  const left = Math.min(rect.right - 190, window.innerWidth - 210);
  el.rowMenu.style.left = `${Math.max(10, left)}px`;
  el.rowMenu.style.top = `${Math.min(rect.bottom + 6, window.innerHeight - 100)}px`;
}

function cerrarMenu() {
  if (state.activeMenuButton) state.activeMenuButton.setAttribute('aria-expanded', 'false');
  state.activeMenuId = null;
  state.activeMenuButton = null;
  el.rowMenu.hidden = true;
}

function resetFilters() {
  state.search = '';
  state.publication = '';
  state.inventory = '';
  state.brand = '';
  state.page = 1;
  el.search.value = '';
  el.publication.value = '';
  el.inventory.value = '';
  el.brandFilter.value = '';
  renderTable();
}

el.search.addEventListener('input', () => { state.search = el.search.value; state.page = 1; renderTable(); });
el.publication.addEventListener('change', () => { state.publication = el.publication.value; state.page = 1; renderTable(); });
el.inventory.addEventListener('change', () => { state.inventory = el.inventory.value; state.page = 1; renderTable(); });
el.brandFilter.addEventListener('change', () => { state.brand = el.brandFilter.value; state.page = 1; renderTable(); });
el.btnClear.addEventListener('click', resetFilters);

el.sortButtons.forEach((button) => button.addEventListener('click', () => {
  if (state.sortBy !== button.dataset.sort) {
    state.sortBy = button.dataset.sort;
    state.sortDirection = 'asc';
  } else if (state.sortDirection === 'asc') state.sortDirection = 'desc';
  else { state.sortBy = ''; state.sortDirection = 'asc'; }
  state.page = 1;
  renderTable();
}));

el.pager.addEventListener('click', (event) => {
  const button = event.target.closest('[data-page]');
  if (!button || button.disabled) return;
  state.page = Number(button.dataset.page);
  renderTable();
});

el.selectAll.addEventListener('change', () => {
  state.pageIds.forEach((id) => el.selectAll.checked ? state.selected.add(id) : state.selected.delete(id));
  renderTable();
});
el.clearSelection.addEventListener('click', () => { state.selected.clear(); renderTable(); });
el.bulkDelete.addEventListener('click', eliminarSeleccion);

el.tbody.addEventListener('click', async (event) => {
  const editButton = event.target.closest('.btn-edit');
  const moreButton = event.target.closest('.btn-more');
  if (editButton) {
    cerrarMenu();
    await editarProducto(Number(editButton.dataset.id));
  } else if (moreButton) {
    if (state.activeMenuButton === moreButton) cerrarMenu();
    else abrirMenu(moreButton);
  }
});

el.tbody.addEventListener('change', async (event) => {
  const target = event.target;
  if (target.matches('.js-row-check')) {
    const id = Number(target.dataset.id);
    if (target.checked) state.selected.add(id);
    else state.selected.delete(id);
    target.closest('tr')?.classList.toggle('is-selected', target.checked);
    updateSelectionUi();
  }
  if (target.matches('.js-publish')) {
    const id = Number(target.dataset.id);
    target.disabled = true;
    try {
      await cambiarEstadoProductoAdmin(id, target.checked);
      await recargarProductos();
      mostrarAlerta('Estado de publicación actualizado.', 'success');
    } catch (error) {
      target.checked = !target.checked;
      handleApiError(error);
    } finally {
      target.disabled = false;
    }
  }
});

el.rowMenu.addEventListener('click', async (event) => {
  const action = event.target.closest('[data-action]')?.dataset.action;
  const product = state.products.find((item) => item.id === state.activeMenuId);
  cerrarMenu();
  if (!product || !action) return;
  if (action === 'delete') await eliminarProducto(product.id);
  if (action === 'duplicate') abrirDrawer(product.raw, { duplicate: true });
});

el.btnAdd.addEventListener('click', () => abrirDrawer());
el.closeButtons.forEach((button) => button.addEventListener('click', cerrarDrawer));
el.scrim?.addEventListener('click', cerrarDrawer);
el.form.addEventListener('submit', guardarFormulario);
el.active.addEventListener('change', actualizarEstadoLabel);
el.image.addEventListener('input', actualizarVistaPrevia);
el.preview.addEventListener('error', () => {
  el.preview.hidden = true;
  el.uploadEmpty.hidden = false;
});

el.addVariant.addEventListener('click', () => {
  capturarVariantesDelEditor();
  state.formVariants.push(nuevaVariante());
  renderVariantEditor();
});
el.variants.addEventListener('click', (event) => {
  const button = event.target.closest('.js-remove-variant');
  if (!button) return;
  const index = Number(button.closest('.js-variant-row').dataset.index);
  capturarVariantesDelEditor();
  state.formVariants.splice(index, 1);
  renderVariantEditor();
});

el.dialogCancel.addEventListener('click', () => cerrarDialogo(false));
el.dialogOk.addEventListener('click', () => cerrarDialogo(true));
el.dialog.addEventListener('click', (event) => { if (event.target === el.dialog) cerrarDialogo(false); });
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.confirmResolve) cerrarDialogo(false);
  else if (event.key === 'Escape' && !el.rowMenu.hidden) cerrarMenu();
  else if (event.key === 'Escape' && el.drawer.classList.contains('is-open')) cerrarDrawer();
});
document.addEventListener('click', (event) => {
  if (!event.target.closest('#rowMenu') && !event.target.closest('.btn-more')) cerrarMenu();
});
window.addEventListener('scroll', cerrarMenu, true);
window.addEventListener('resize', cerrarMenu);

el.tbody.addEventListener('error', (event) => {
  if (!event.target.matches?.('.tca-thumb')) return;
  const placeholder = document.createElement('span');
  placeholder.className = 'tca-thumb tca-thumb--empty';
  placeholder.innerHTML = '<i class="bi bi-box-seam"></i>';
  event.target.replaceWith(placeholder);
}, true);
el.dialogItem.addEventListener('error', (event) => {
  if (!event.target.matches?.('.tca-thumb')) return;
  const placeholder = document.createElement('span');
  placeholder.className = 'tca-thumb tca-thumb--empty';
  placeholder.innerHTML = '<i class="bi bi-box-seam"></i>';
  event.target.replaceWith(placeholder);
}, true);

if (ensureAdminAccess()) {
  try {
    await cargarMaestros({ force: true });
    const ready = OPCIONES.marcasDetalle.length && OPCIONES.categoriasDetalle.length && OPCIONES.coloresDetalle.length;
    if (!ready) mostrarAlerta('No se pudieron cargar marcas, categorías y colores del backend. Verifica que el backend esté actualizado y disponible.');
    await recargarProductos();
  } catch (error) {
    handleApiError(error);
    el.tbody.innerHTML = '<tr><td colspan="8" class="tca-table__empty">No se pudieron cargar los productos del backend.</td></tr>';
  }
}
