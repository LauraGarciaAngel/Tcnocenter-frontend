// Estado y panel reutilizable del carrito de compras.

const CART_STORAGE_KEY = 'tcno_cart';
const MAX_CART_ITEMS = 2;
let cartItems = [];
let cartInitialized = false;
let limitTimer = 0;

function showLimitWarning(message = `Solo puedes llevar máximo ${MAX_CART_ITEMS} unidades por pedido.`) {
  const alertBox = document.querySelector('[data-cart-limit-alert]');
  if (!alertBox) return;
  window.clearTimeout(limitTimer);
  alertBox.textContent = message;
  alertBox.hidden = false;
  limitTimer = window.setTimeout(() => {
    alertBox.hidden = true;
    alertBox.textContent = '';
  }, 4500);
}

function hideLimitWarning() {
  const alertBox = document.querySelector('[data-cart-limit-alert]');
  if (!alertBox) return;
  window.clearTimeout(limitTimer);
  alertBox.hidden = true;
  alertBox.textContent = '';
}

function readCart() {
  try {
    const storedCart = JSON.parse(localStorage.getItem(CART_STORAGE_KEY) || '[]');
    return Array.isArray(storedCart)
      ? storedCart.filter((item) => item?.product?.id != null && Number(item.quantity) > 0)
      : [];
  } catch (error) {
    console.error('No se pudo leer el carrito guardado:', error);
    return [];
  }
}

cartItems = readCart();

function saveCart() {
  localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartItems));
  renderCart();
  window.dispatchEvent(new CustomEvent('tcno:cart-updated', { detail: getCartSummary() }));
}

function getCartSummary() {
  if (!cartInitialized) {
    cartItems = readCart();
  }
  return {
    items: cartItems,
    count: cartItems.reduce((total, item) => total + item.quantity, 0),
    total: cartItems.reduce((total, item) => total + item.product.price * item.quantity, 0)
  };
}

function formatCartCurrency(value) {
  return `$${Number(value).toLocaleString('es-CO')} COP`;
}

function addToCart(product, quantity = 1) {
  if (!product || product.id == null || Number(product.price) < 0) {
    console.error('No se puede agregar un producto inválido al carrito.', product);
    return false;
  }

  const requestedQuantity = Math.max(1, Number(quantity) || 1);
  const currentTotal = getCartSummary().count;
  if (currentTotal + requestedQuantity > MAX_CART_ITEMS) {
    showLimitWarning(`Límite alcanzado: solo puedes llevar máximo ${MAX_CART_ITEMS} unidades por pedido.`);
    openCart();
    return false;
  }

  const existingItem = cartItems.find((item) => String(item.product.id) === String(product.id));
  const stock = Number(product.stock || 0);
  const nextQuantity = (existingItem?.quantity || 0) + requestedQuantity;
  const safeQuantity = stock > 0 ? Math.min(nextQuantity, stock) : nextQuantity;

  if (existingItem) {
    existingItem.quantity = safeQuantity;
    existingItem.product = product;
  } else {
    cartItems.push({ product, quantity: Math.max(1, safeQuantity) });
  }

  hideLimitWarning();
  saveCart();
  openCart();
  return true;
}

function updateQuantity(productId, quantity) {
  const item = cartItems.find((cartItem) => String(cartItem.product.id) === String(productId));
  if (!item) return false;

  const requestedQuantity = Math.max(1, Number(quantity) || 1);
  const otherUnits = cartItems
    .filter((cartItem) => String(cartItem.product.id) !== String(productId))
    .reduce((sum, cartItem) => sum + cartItem.quantity, 0);

  if (otherUnits + requestedQuantity > MAX_CART_ITEMS) {
    showLimitWarning(`Límite alcanzado: solo puedes llevar máximo ${MAX_CART_ITEMS} unidades por pedido.`);
    return false;
  }

  const stock = Number(item.product.stock || 0);
  item.quantity = stock > 0 ? Math.min(requestedQuantity, stock) : requestedQuantity;
  hideLimitWarning();
  saveCart();
  return true;
}

function removeFromCart(productId) {
  cartItems = cartItems.filter((item) => String(item.product.id) !== String(productId));
  saveCart();
}

function clearCart() {
  cartItems = [];
  saveCart();
}

function resetToGuest() {
  cartItems = [];
  try {
    localStorage.removeItem(CART_STORAGE_KEY);
    localStorage.removeItem('tcnocenter:inicio:cart');
  } catch (error) {
    console.error('No se pudo limpiar el carrito al pasar a invitado:', error);
  }
  closeCart();
  renderCart();
  window.dispatchEvent(new CustomEvent('tcno:cart-updated', { detail: getCartSummary() }));
}

async function confirmCartItemRemoval(productId) {
  const item = cartItems.find((cartItem) => String(cartItem.product.id) === String(productId));
  if (!item) return;

  let confirmed;
  try {
    confirmed = await window.TcnoConfirm({
      title: 'Eliminar producto del carrito',
      message: `¿Quieres quitar ${item.product.name} del carrito?`,
      confirmLabel: 'Sí, eliminar'
    });
  } catch (error) {
    console.error('No se pudo confirmar la eliminación del producto:', error);
    return;
  }

  if (confirmed && cartItems.some((cartItem) => String(cartItem.product.id) === String(productId))) {
    removeFromCart(productId);
  }
}

function openCart() {
  const drawer = document.querySelector('[data-cart-drawer]');
  const backdrop = document.querySelector('[data-cart-close].tcno-cart-backdrop');
  if (!drawer || !backdrop) return;

  drawer.classList.add('is-open');
  drawer.setAttribute('aria-hidden', 'false');
  backdrop.classList.add('is-visible');
  document.body.classList.add('tcno-cart-open');
}

function closeCart() {
  const drawer = document.querySelector('[data-cart-drawer]');
  const backdrop = document.querySelector('[data-cart-close].tcno-cart-backdrop');
  if (!drawer || !backdrop) return;

  drawer.classList.remove('is-open');
  drawer.setAttribute('aria-hidden', 'true');
  backdrop.classList.remove('is-visible');
  document.body.classList.remove('tcno-cart-open');
}

function renderCart() {
  // Se limita al panel lateral: otras vistas (p. ej. Inicio) tienen su propio
  // diálogo con atributos [data-cart-items]/[data-cart-total] que no deben usarse aquí.
  const drawer = document.querySelector('[data-cart-drawer]');
  const itemsContainer = drawer?.querySelector('[data-cart-items]');
  const emptyState = drawer?.querySelector('[data-cart-empty]');
  const itemCountElement = drawer?.querySelector('[data-cart-item-count]');
  const totalElement = drawer?.querySelector('[data-cart-total]');
  const checkoutButton = drawer?.querySelector('[data-cart-checkout]');
  const countElements = document.querySelectorAll('[data-cart-count]');
  const summary = getCartSummary();

  countElements.forEach((element) => {
    element.textContent = String(summary.count);
    element.hidden = summary.count === 0;
  });

  if (itemCountElement) {
    const productLabel = summary.count === 1 ? 'producto' : 'productos';
    itemCountElement.textContent = `(${summary.count} ${productLabel})`;
  }

  if (!itemsContainer || !emptyState || !totalElement || !checkoutButton) return;

  itemsContainer.replaceChildren();
  emptyState.hidden = summary.items.length > 0;
  totalElement.textContent = formatCartCurrency(summary.total);
  checkoutButton.disabled = summary.items.length === 0;

  summary.items.forEach(({ product, quantity }) => {
    const item = document.createElement('article');
    item.className = 'tcno-cart-item';
    item.dataset.cartId = String(product.id);

    const productUrl = new URL('producto.html', window.location.href);
    productUrl.searchParams.set('id', String(product.id));
    if (product.selectedColor) {
      productUrl.searchParams.set('color', product.selectedColor);
    }

    const imageLink = document.createElement('a');
    imageLink.href = productUrl.href;
    imageLink.className = 'tcno-cart-item-image-link';
    imageLink.setAttribute('aria-label', `Ver detalle de ${product.name}`);

    const image = document.createElement('img');
    image.src = product.image || '';
    image.alt = `Imagen de ${product.name}`;
    image.loading = 'lazy';
    imageLink.append(image);

    const details = document.createElement('div');
    details.className = 'tcno-cart-item-details';

    const nameLink = document.createElement('a');
    nameLink.href = productUrl.href;
    nameLink.className = 'tcno-cart-item-name-link';

    const name = document.createElement('h3');
    name.textContent = product.name;
    nameLink.append(name);

    const metadata = document.createElement('p');
    const displayValue = product.display ?? product.pantalla;
    const storageValue = product.storage ?? product.almacenamiento;
    const cameraValue = product.camera ?? product.camaraPrincipal;
    const display = displayValue ? `<strong>Pantalla:</strong> ${String(displayValue).trim()}` : '';
    const storageText = String(storageValue ?? '').trim();
    const storage = storageText
      ? `<strong>Almacenamiento:</strong> ${storageText}${/^\d+(?:[.,]\d+)?$/.test(storageText) ? ' GB' : ''}`
      : '';
    const cameraText = String(cameraValue ?? '').trim();
    const camera = cameraText
      ? `<strong>Cámara:</strong> ${cameraText}${/^\d+(?:[.,]\d+)?$/.test(cameraText) ? ' MP' : ''}`
      : '';
    const color = product.selectedColor ? `<strong>Color:</strong> ${product.selectedColor}` : '';
    const price = `<strong>Precio:</strong> ${formatCartCurrency(product.price)}`;
    metadata.innerHTML = [display, storage, camera, color, price].filter(Boolean).join(' | ');

    const atLimit = summary.count >= MAX_CART_ITEMS;
    const controls = document.createElement('div');
    controls.className = 'tcno-cart-item-controls';
    controls.innerHTML = `
      ${quantity === 1
        ? `<button type="button" class="tcno-cart-decrease-remove" data-cart-decrease aria-label="Eliminar producto">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
              stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 6h18"></path>
              <path d="M8 6V4h8v2"></path>
              <path d="m19 6-1 14H6L5 6"></path>
              <path d="M10 11v5M14 11v5"></path>
            </svg>
          </button>`
        : '<button type="button" data-cart-decrease aria-label="Disminuir cantidad">−</button>'}
      <span aria-label="Cantidad">${quantity}</span>
      <button type="button" data-cart-increase aria-label="Aumentar cantidad" ${atLimit ? 'disabled title="Límite máximo de 2 unidades alcanzado"' : ''}>+</button>
      ${quantity > 1 ? '<button type="button" class="tcno-cart-remove" data-cart-remove>Eliminar</button>' : ''}
    `;

    details.append(nameLink, metadata, controls);
    item.append(imageLink, details);
    itemsContainer.append(item);
  });
}

function productFromCard(card) {
  try {
    return JSON.parse(card.dataset.productData);
  } catch (error) {
    console.error('La tarjeta no contiene datos válidos para el carrito:', error);
    return null;
  }
}

function initializeCart() {
  if (cartInitialized) {
    renderCart();
    return;
  }

  cartInitialized = true;
  cartItems = readCart();
  renderCart();
  window.dispatchEvent(new CustomEvent('tcno:cart-updated', { detail: getCartSummary() }));

  document.addEventListener('click', (event) => {
    const cartToggle = event.target.closest('[data-cart-toggle]');
    if (cartToggle) {
      event.preventDefault();
      openCart();
      return;
    }

    const closeButton = event.target.closest('[data-cart-close]');
    if (closeButton) {
      closeCart();
      return;
    }

    const checkoutButton = event.target.closest('[data-cart-checkout]');
    if (checkoutButton) {
      event.preventDefault();
      if (!checkoutButton.disabled) {
        window.dispatchEvent(new CustomEvent('tcno:cart-checkout'));
      }
      return;
    }

    const addButton = event.target.closest('[data-add-cart]');
    if (addButton) {
      const productSource = addButton.closest('[data-product]') || addButton;
      const product = productFromCard(productSource);
      if (product) addToCart(product);
      return;
    }

    const cartItem = event.target.closest('[data-cart-id]');
    if (!cartItem) return;

    const productId = cartItem.dataset.cartId;
    const currentQuantity = cartItems.find((item) => String(item.product.id) === productId)?.quantity || 1;
    if (event.target.closest('[data-cart-increase]')) updateQuantity(productId, currentQuantity + 1);
    if (event.target.closest('[data-cart-decrease]')) {
      if (currentQuantity === 1) void confirmCartItemRemoval(productId);
      else updateQuantity(productId, currentQuantity - 1);
      return;
    }
    if (event.target.closest('[data-cart-remove]')) void confirmCartItemRemoval(productId);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeCart();
  });

  window.addEventListener('storage', (event) => {
    if (event.key === CART_STORAGE_KEY) {
      cartItems = readCart();
      renderCart();
    }
  });

  window.addEventListener('tcno:auth-changed', (event) => {
    if (event.detail?.reason === 'logout') {
      resetToGuest();
    }
  });
}

window.TcnoCart = {
  MAX_ITEMS: MAX_CART_ITEMS,
  add: addToCart,
  remove: removeFromCart,
  clear: clearCart,
  resetToGuest,
  updateQuantity,
  confirmRemoval: confirmCartItemRemoval,
  showLimitWarning,
  open: openCart,
  close: closeCart,
  getSummary: getCartSummary
};

document.addEventListener('DOMContentLoaded', initializeCart);
document.addEventListener('tcno:components-ready', initializeCart);
