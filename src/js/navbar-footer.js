// ============================================================================
// navbar-footer.js — Carga e inicializa los componentes compartidos
// ============================================================================

const currentScriptUrl = new URL(document.currentScript.src);
const componentsBaseUrl = new URL('../components/', currentScriptUrl);
const componentCacheVersion = currentScriptUrl.searchParams.get('v');
const adminDashboardUrl = new URL('../html/Administrador/admin_dashboard.html', document.currentScript.src).href;
const profilePageUrl = new URL('../html/perfil.html', document.currentScript.src).href;
const ordersPageUrl = new URL('../html/mis_pedidos.html', document.currentScript.src).href;
const checkoutPageUrl = new URL('../html/checkout.html', document.currentScript.src).href;
const authModuleUrlObj = new URL('./auth.js', currentScriptUrl);
if (componentCacheVersion) authModuleUrlObj.searchParams.set('v', componentCacheVersion);
const authModuleUrl = authModuleUrlObj.href;
const favoritesProductsUrlObj = new URL('../js/Administrador/productos.js?v=20261207-02', document.currentScript.src);
const favoritesProductsModuleUrl = favoritesProductsUrlObj.href;
const fallbackProductImageUrl = new URL('../assets/images/movil.png', document.currentScript.src).href;
const authModulePromise = import(authModuleUrl).then((mod) => mod.default || window.TcnoAuth);
const pendingAccountToastMessages = [];

window.addEventListener('tcno:account-toast', (event) => {
  const message = event.detail?.message;
  if (typeof message !== 'string' || !message.trim()) return;

  if (typeof window.TcnoAccountToast === 'function') {
    window.TcnoAccountToast(message);
  } else {
    pendingAccountToastMessages.push(message);
  }
});

if (!window.TcnoFavorites) {
  window.TcnoFavorites = (() => {
    const storageKey = 'tcno_catalog_favorites';
    const legacyStorageKey = 'tcnocenter:inicio:favorites';

    function readIds(key) {
      let raw;
      try {
        raw = localStorage.getItem(key);
      } catch (error) {
        console.error(`No se pudieron leer los favoritos guardados en ${key}:`, error);
        return new Set();
      }
      if (!raw) return new Set();

      try {
        const values = JSON.parse(raw);
        if (!Array.isArray(values)) {
          console.error(`Los favoritos guardados en ${key} no tienen el formato esperado.`);
          return new Set();
        }
        return new Set(values
          .filter((id) => typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id)))
          .map(String));
      } catch (error) {
        console.error(`No se pudieron interpretar los favoritos guardados en ${key}:`, error);
        return new Set();
      }
    }

    function getIds() {
      return readIds(storageKey);
    }

    function setIds(values) {
      const ids = [...new Set(Array.from(values)
        .filter((id) => (typeof id === 'string' && id.trim()) ||
          (typeof id === 'number' && Number.isFinite(id)))
        .map(String))];
      localStorage.setItem(storageKey, JSON.stringify(ids));
      window.dispatchEvent(new CustomEvent('tcno:favorites-changed', { detail: { ids } }));
      return new Set(ids);
    }

    const legacyIds = readIds(legacyStorageKey);
    if (legacyIds.size) {
      const currentIds = getIds();
      const ids = new Set([...currentIds, ...legacyIds]);
      try {
        if (ids.size !== currentIds.size) setIds(ids);
        localStorage.removeItem(legacyStorageKey);
      } catch (error) {
        console.error('No se pudieron migrar los favoritos guardados:', error);
      }
    }

    return Object.freeze({
      storageKey,
      getIds,
      setIds,
      has: (id) => getIds().has(String(id)),
      count: () => getIds().size,
      toggle(id) {
        const ids = getIds();
        const key = String(id);
        if (ids.has(key)) {
          ids.delete(key);
          setIds(ids);
          return false;
        }
        ids.add(key);
        setIds(ids);
        return true;
      }
    });
  })();
}

// Limpiar cualquier almacenamiento legado con credenciales en claro.
try {
  localStorage.removeItem('tcnoUsers');
} catch {
  // Ignorar si localStorage no está disponible
}

async function loadComponents() {
  const allowedComponents = new Set(['navbar', 'footer', 'admin-layout', 'cart-drawer']);
  const placeholders = Array.from(document.querySelectorAll('[data-component], #navbar-container'))
    .filter((placeholder) => placeholder.dataset.loading !== 'true');

  let cartPlaceholder;
  if (!document.querySelector('[data-component="cart-drawer"]')) {
    cartPlaceholder = document.createElement('div');
    cartPlaceholder.dataset.component = 'cart-drawer';
    document.body.append(cartPlaceholder);
    placeholders.push(cartPlaceholder);
  }

  await Promise.all(placeholders.map(async (placeholder) => {
    const componentName = placeholder.getAttribute('data-component') || 'navbar';
    if (!allowedComponents.has(componentName)) {
      throw new Error(`Componente de interfaz desconocido: ${componentName}`);
    }

    placeholder.dataset.loading = 'true';
    const componentUrl = new URL(`${componentName}.html`, componentsBaseUrl);
    if (componentCacheVersion) componentUrl.searchParams.set('v', componentCacheVersion);
    const response = await fetch(componentUrl);
    if (placeholder === cartPlaceholder && response.status === 404) {
      placeholder.remove();
      return;
    }
    if (!response.ok) {
      throw new Error(`No se pudo cargar ${componentUrl}: ${response.status} ${response.statusText}`);
    }

    placeholder.outerHTML = await response.text();
  }));
}

function initializeComponents() {
  if (typeof lucide !== 'undefined' && lucide.createIcons) {
    lucide.createIcons();
  }
  initializeConfirmationModal();
  document.dispatchEvent(new CustomEvent('tcno:components-ready'));
  initializeFavoritesDrawer();

  if (typeof window.initAdminDashboard === 'function') {
    window.initAdminDashboard();
  }

  const currentPage = window.location.pathname.split('/').pop() || 'index.html';
  document.querySelectorAll('.tcno-navbar .nav-link[href]').forEach((link) => {
    const href = link.getAttribute('href');
    const isPlaceholderLink = !href || href === '#' || href.startsWith('#');
    const linkPage = isPlaceholderLink
      ? null
      : new URL(link.href, document.baseURI).pathname.split('/').pop();
    const isCurrentPage = linkPage === currentPage;
    link.classList.toggle('active', isCurrentPage);

    if (isCurrentPage) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  });

  const togglers = document.querySelectorAll('.navbar [data-bs-toggle="collapse"]');
  togglers.forEach((toggler) => {
    toggler.addEventListener('click', (event) => {
      event.preventDefault();
      const targetSelector = toggler.getAttribute('data-bs-target');
      if (targetSelector) {
        const targetElement = document.querySelector(targetSelector);
        if (targetElement) {
          targetElement.classList.toggle('show');
          const isExpanded = targetElement.classList.contains('show');
          toggler.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
        }
      }
    });
  });

  initializeAccountRegistration();
}

function initializeConfirmationModal() {
  const modalElement = document.querySelector('[data-tcno-confirm-modal]');
  const titleElement = modalElement?.querySelector('[data-tcno-confirm-title]');
  const messageElement = modalElement?.querySelector('[data-tcno-confirm-message]');
  const confirmButton = modalElement?.querySelector('[data-tcno-confirm-accept]');
  const cancelButton = modalElement?.querySelector('[data-tcno-confirm-cancel]');
  const closeButton = modalElement?.querySelector('[data-tcno-confirm-close]');
  const Modal = window.bootstrap?.Modal;

  if (!modalElement || !titleElement || !messageElement || !confirmButton) {
    return;
  }

  let resolveConfirmation;

  if (Modal) {
    const modal = Modal.getOrCreateInstance(modalElement);

    confirmButton.addEventListener('click', () => {
      if (!resolveConfirmation) return;
      const resolve = resolveConfirmation;
      resolveConfirmation = undefined;
      modal.hide();
      resolve(true);
    });

    modalElement.addEventListener('hidden.bs.modal', () => {
      if (!resolveConfirmation) return;
      const resolve = resolveConfirmation;
      resolveConfirmation = undefined;
      resolve(false);
    });

    window.TcnoConfirm = ({ title, message, confirmLabel }) => new Promise((resolve) => {
      resolveConfirmation?.(false);
      resolveConfirmation = resolve;
      titleElement.textContent = title;
      messageElement.textContent = message;
      confirmButton.textContent = confirmLabel;
      modal.show();
    });
    return;
  }

  const closeFallback = (accepted) => {
    modalElement.classList.remove('show');
    modalElement.style.display = 'none';
    modalElement.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    if (resolveConfirmation) {
      const resolve = resolveConfirmation;
      resolveConfirmation = undefined;
      resolve(accepted);
    }
  };

  confirmButton.addEventListener('click', () => closeFallback(true));
  cancelButton?.addEventListener('click', () => closeFallback(false));
  closeButton?.addEventListener('click', () => closeFallback(false));
  modalElement.addEventListener('click', (event) => {
    if (event.target === modalElement) closeFallback(false);
  });

  window.TcnoConfirm = ({ title, message, confirmLabel }) => new Promise((resolve) => {
    resolveConfirmation?.(false);
    resolveConfirmation = resolve;
    titleElement.textContent = title;
    messageElement.textContent = message;
    confirmButton.textContent = confirmLabel;
    modalElement.style.display = 'block';
    modalElement.classList.add('show');
    modalElement.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
  });
}

function initializeFavoritesDrawer() {
  const toggle = document.querySelector('[data-favorites-toggle]');
  const drawer = document.querySelector('[data-favorites-drawer]');
  const backdrop = document.querySelector('[data-favorites-backdrop]');
  const closeButton = drawer?.querySelector('[data-favorites-close]');
  const clearButton = drawer?.querySelector('[data-favorites-clear]');
  const countBadge = toggle?.querySelector('[data-favorites-count]');
  const totalLabel = drawer?.querySelector('[data-favorites-total]');
  const status = drawer?.querySelector('[data-favorites-status]');
  const emptyState = drawer?.querySelector('[data-favorites-empty]');
  const emptyMessage = drawer?.querySelector('[data-favorites-empty-message]');
  const items = drawer?.querySelector('[data-favorites-items]');

  if (!toggle) return;
  if (!drawer || !backdrop || !closeButton || !clearButton || !countBadge ||
      !totalLabel || !status || !emptyState || !emptyMessage || !items) {
    console.error('No se pudo inicializar el panel de favoritos: faltan elementos del componente.');
    return;
  }

  let productsPromise;
  let renderVersion = 0;
  let lastFocusedElement = toggle;
  const currency = new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0
  });

  function updateCount() {
    const total = window.TcnoFavorites.count();
    countBadge.textContent = total > 99 ? '99+' : String(total);
    countBadge.hidden = total === 0;
    clearButton.hidden = total === 0;
    toggle.setAttribute(
      'aria-label',
      total ? `Favoritos: ${total} ${total === 1 ? 'producto' : 'productos'}` : 'Favoritos'
    );
  }

  function createFavoriteItem(product) {
    const id = String(product.id);
    const brand = String(product.marca || '');
    const model = String(product.modelo || '');
    const name = model.toLocaleLowerCase('es').startsWith(brand.toLocaleLowerCase('es'))
      ? model
      : `${brand} ${model}`.trim();
    const item = document.createElement('li');
    item.className = 'tcno-favorites-item';

    const link = document.createElement('a');
    link.className = 'tcno-favorites-item-link';
    const productUrl = new URL('producto.html', document.baseURI);
    productUrl.searchParams.set('id', id);
    link.href = productUrl.href;

    const image = document.createElement('img');
    image.className = 'tcno-favorites-item-image';
    image.alt = '';
    image.loading = 'lazy';
    const imagePath = typeof product.imagen === 'string' ? product.imagen : '';
    image.src = imagePath
      ? imagePath.startsWith('data:')
        ? imagePath
        : new URL(imagePath, document.baseURI).href
      : fallbackProductImageUrl;
    image.addEventListener('error', () => {
      if (image.src !== fallbackProductImageUrl) image.src = fallbackProductImageUrl;
      else image.hidden = true;
    }, { once: true });

    const details = document.createElement('span');
    details.className = 'tcno-favorites-item-details';
    const productName = document.createElement('strong');
    productName.textContent = name;
    const price = document.createElement('span');
    const priceValue = Number(product.precio);
    price.textContent = Number.isFinite(priceValue)
      ? `${currency.format(priceValue)} COP`
      : 'Precio no disponible';
    details.append(productName, price);
    link.append(image, details);

    const removeButton = document.createElement('button');
    removeButton.className = 'tcno-favorites-remove';
    removeButton.type = 'button';
    removeButton.dataset.favoriteRemove = id;
    removeButton.setAttribute('aria-label', `Quitar ${name} de favoritos`);
    removeButton.textContent = '×';
    item.append(link, removeButton);
    return item;
  }

  async function renderFavorites() {
    const version = ++renderVersion;
    const favoriteIds = window.TcnoFavorites.getIds();
    totalLabel.textContent = favoriteIds.size ? `(${favoriteIds.size})` : '';
    items.replaceChildren();
    items.hidden = true;
    status.hidden = true;
    emptyState.hidden = true;

    if (!favoriteIds.size) {
      emptyMessage.textContent = 'Aún no tienes productos guardados.';
      emptyState.hidden = false;
      return;
    }

    status.textContent = 'Cargando favoritos…';
    status.hidden = false;

    try {
      productsPromise ??= import(favoritesProductsModuleUrl).then(({ cargarProductos }) => cargarProductos());
      const products = await productsPromise;
      if (version !== renderVersion) return;

      const favoriteProducts = products.filter((product) =>
        product.activo !== false && favoriteIds.has(String(product.id))
      );
      status.hidden = true;
      if (!favoriteProducts.length) {
        emptyMessage.textContent = 'Los productos guardados ya no están disponibles.';
        emptyState.hidden = false;
        return;
      }

      items.replaceChildren(...favoriteProducts.map(createFavoriteItem));
      items.hidden = false;
    } catch (error) {
      if (version !== renderVersion) return;
      productsPromise = undefined;
      console.error('No se pudieron cargar los productos favoritos:', error);
      status.textContent = 'No se pudieron cargar tus favoritos. Intenta de nuevo.';
      status.hidden = false;
    }
  }

  function setOpen(open) {
    drawer.classList.toggle('is-open', open);
    drawer.setAttribute('aria-hidden', String(!open));
    drawer.inert = !open;
    backdrop.classList.toggle('is-visible', open);
    toggle.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('tcno-favorites-open', open);

    if (open) {
      lastFocusedElement = document.activeElement instanceof HTMLElement ? document.activeElement : toggle;
      window.TcnoCart?.close();
      updateCount();
      renderFavorites();
      requestAnimationFrame(() => closeButton.focus());
    } else if (lastFocusedElement.isConnected) {
      lastFocusedElement.focus();
    } else {
      toggle.focus();
    }
  }

  updateCount();
  toggle.addEventListener('click', () => setOpen(!drawer.classList.contains('is-open')));
  closeButton.addEventListener('click', () => setOpen(false));
  clearButton.addEventListener('click', async () => {
    const total = window.TcnoFavorites.count();
    if (!total) return;

    let confirmed;
    try {
      confirmed = await window.TcnoConfirm({
        title: 'Vaciar favoritos',
        message: `¿Quieres eliminar ${total === 1 ? 'este producto' : 'todos estos productos'} de tus favoritos?`,
        confirmLabel: 'Sí, vaciar'
      });
    } catch (error) {
      console.error('No se pudo confirmar el vaciado de favoritos:', error);
      return;
    }

    if (confirmed) window.TcnoFavorites.setIds([]);
  });
  backdrop.addEventListener('click', () => setOpen(false));

  items.addEventListener('click', (event) => {
    const removeButton = event.target.closest('[data-favorite-remove]');
    if (removeButton) {
      window.TcnoFavorites.toggle(removeButton.dataset.favoriteRemove);
      requestAnimationFrame(() => closeButton.focus());
      return;
    }
    if (event.target.closest('a')) setOpen(false);
  });

  drawer.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (event.key !== 'Tab') return;

    const focusable = Array.from(drawer.querySelectorAll('a[href], button:not(:disabled)'))
      .filter((element) => !element.closest('[hidden]'));
    const first = focusable[0];
    const last = focusable.at(-1);
    if (!first || !last) {
      event.preventDefault();
    } else if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  const refreshFavorites = () => {
    updateCount();
    if (drawer.classList.contains('is-open')) renderFavorites();
  };
  window.addEventListener('tcno:favorites-changed', refreshFavorites);
  window.addEventListener('storage', (event) => {
    if (event.key === window.TcnoFavorites.storageKey) refreshFavorites();
  });
}

async function initializeAccountRegistration() {
  const accountToggle = document.querySelector('[data-account-toggle]');
  const accountMenu = document.querySelector('[data-account-menu]');
  const registerModal = document.querySelector('[data-register-modal]');
  const registerForm = document.querySelector('[data-register-form]');
  const loginModal = document.querySelector('[data-login-modal]');
  const loginForm = document.querySelector('[data-login-form]');
  const accountToast = document.querySelector('[data-account-toast]');
  const accountToastMessage = document.querySelector('[data-account-toast-message]');

  if (!accountToggle || !accountMenu || !registerModal || !registerForm ||
      !loginModal || !loginForm || !accountToast || !accountToastMessage) {
    return;
  }

  let TcnoAuth;
  try {
    TcnoAuth = await authModulePromise;
  } catch (error) {
    console.error('No se pudo cargar el módulo de autenticación:', error);
    return;
  }

  const accountLabel = accountToggle.querySelector('[data-account-label]');
  const guestMenu = accountMenu.querySelector('[data-account-guest-menu]');
  const authMenu = accountMenu.querySelector('[data-account-auth-menu]');
  const menuName = accountMenu.querySelector('[data-account-menu-name]');
  const menuEmail = accountMenu.querySelector('[data-account-menu-email]');
  const menuRole = accountMenu.querySelector('[data-account-menu-role]');
  const profileLink = accountMenu.querySelector('[data-account-profile]');
  const ordersLink = accountMenu.querySelector('[data-account-orders]');
  const adminLink = accountMenu.querySelector('[data-account-admin]');
  const logoutButton = accountMenu.querySelector('[data-account-logout]');

  if (profileLink) {
    profileLink.href = profilePageUrl;
  }
  if (ordersLink) {
    ordersLink.href = ordersPageUrl;
  }
  if (adminLink) {
    adminLink.href = adminDashboardUrl;
  }

  let toastTimer = 0;
  let toastDismissTimer = 0;

  const dismissAccountToast = () => {
    window.clearTimeout(toastTimer);
    window.clearTimeout(toastDismissTimer);
    toastTimer = 0;
    toastDismissTimer = 0;
    accountToast.classList.remove('is-visible');
    accountToast.hidden = true;
    accountToastMessage.textContent = '';
  };

  const showAccountToast = (message, afterDismiss = () => {}) => {
    window.clearTimeout(toastTimer);
    window.clearTimeout(toastDismissTimer);
    accountToastMessage.textContent = message;
    accountToast.hidden = false;
    window.requestAnimationFrame(() => accountToast.classList.add('is-visible'));

    toastTimer = window.setTimeout(() => {
      accountToast.classList.remove('is-visible');
      toastDismissTimer = window.setTimeout(() => {
        accountToast.hidden = true;
        accountToastMessage.textContent = '';
        toastTimer = 0;
        toastDismissTimer = 0;
        afterDismiss();
      }, 180);
    }, 3000);
  };

  window.TcnoAccountToast = showAccountToast;
  pendingAccountToastMessages.splice(0).forEach((message) => showAccountToast(message));

  const syncNavbarAuthState = () => {
    const authenticated = TcnoAuth.isAuthenticated();
    const user = authenticated ? TcnoAuth.getCurrentUser() : null;

    accountToggle.classList.toggle('is-authenticated', Boolean(user));

    if (accountLabel) {
      const firstName = user ? user.nombreCompleto.split(/\s+/)[0] : '';
      accountLabel.textContent = firstName;
      accountLabel.hidden = !user;
    }

    accountToggle.setAttribute(
      'aria-label',
      user ? `Cuenta de ${user.nombreCompleto}` : 'Mi Cuenta'
    );

    if (guestMenu) guestMenu.hidden = Boolean(user);
    if (authMenu) authMenu.hidden = !user;

    if (user) {
      if (menuName) menuName.textContent = user.nombreCompleto;
      if (menuEmail) menuEmail.textContent = user.correoElectronico;
      if (menuRole) {
        menuRole.textContent = user.rol === 'admin' ? 'Administrador' : 'Cliente';
        menuRole.classList.toggle('is-admin', user.rol === 'admin');
      }
      if (adminLink) {
        adminLink.hidden = user.rol !== 'admin';
      }
    }
  };

  syncNavbarAuthState();
  window.addEventListener('tcno:auth-changed', syncNavbarAuthState);
  window.addEventListener('storage', (event) => {
    if (event.key === 'tcno_auth_token' || event.key === 'tcnoCurrentUser') {
      syncNavbarAuthState();
    }
  });

  // Mostrar aviso tras un cierre de sesión exitoso
  try {
    const logoutNotice = sessionStorage.getItem('tcno_logout_notice');
    if (logoutNotice) {
      sessionStorage.removeItem('tcno_logout_notice');
      showAccountToast(logoutNotice);
    }
  } catch {
    // Ignorar si sessionStorage está restringido
  }

  window.addEventListener('tcno:cart-checkout', () => {
    window.TcnoCart?.close();
    window.location.href = checkoutPageUrl;
  });

  const syncModalBodyLock = () => {
    const isAnyModalOpen = !registerModal.hidden || Boolean(loginModal && !loginModal.hidden);
    document.body.classList.toggle('tcno-modal-open', isAnyModalOpen);
  };

  const setAccountMenuVisibility = (isVisible) => {
    accountMenu.hidden = !isVisible;
    accountToggle.setAttribute('aria-expanded', String(isVisible));
  };

  const setModalVisibility = (isVisible) => {
    if (!isVisible) {
      dismissAccountToast();
    }
    registerModal.hidden = !isVisible;
    syncModalBodyLock();
    if (isVisible) {
      registerModal.querySelector('input')?.focus();
    }
  };

  const setLoginModalVisibility = (isVisible) => {
    if (!loginModal) {
      return;
    }
    if (!isVisible) {
      dismissAccountToast();
    }
    loginModal.hidden = !isVisible;
    syncModalBodyLock();
    if (isVisible) {
      loginModal.querySelector('input')?.focus();
    }
  };

  // Si fue redirigido desde una ruta protegida como perfil.html, abrir el modal de login
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('auth') === 'login' && !TcnoAuth.isAuthenticated()) {
      setLoginModalVisibility(true);
      const loginStatus = loginForm.querySelector('[data-login-status]');
      if (loginStatus) {
        if (params.get('reason') === 'perfil') {
          loginStatus.textContent = 'Inicia sesión para acceder a tu perfil personal.';
        } else if (params.get('reason') === 'admin') {
          loginStatus.textContent = 'Inicia sesión con una cuenta de administrador para acceder al panel.';
        } else if (params.get('reason') === 'checkout') {
          loginStatus.textContent = 'Inicia sesión para continuar con los detalles de tu pedido.';
        } else if (params.get('reason') === 'pedidos') {
          loginStatus.textContent = 'Inicia sesión para consultar tu historial de compras.';
        }
      }
      params.delete('auth');
      params.delete('reason');
      const cleanSearch = params.toString();
      const cleanUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
    }
  } catch {
    // Ignorar errores de URL
  }

  accountToggle.addEventListener('click', () => {
    setAccountMenuVisibility(accountMenu.hidden);
  });

  document.querySelectorAll('[data-register-open]').forEach((button) => {
    button.addEventListener('click', () => {
      setAccountMenuVisibility(false);
      setLoginModalVisibility(false);
      setModalVisibility(true);
    });
  });

  document.querySelectorAll('[data-account-login]').forEach((button) => {
    button.addEventListener('click', () => {
      setAccountMenuVisibility(false);
      setModalVisibility(false);
      setLoginModalVisibility(true);
    });
  });

  logoutButton?.addEventListener('click', async () => {
    setAccountMenuVisibility(false);
    const confirmed = await window.TcnoConfirm({
      title: 'Cerrar sesión',
      message: '¿Deseas cerrar tu sesión actual? Se limpiarán tus credenciales y volverás al carrito de invitado.',
      confirmLabel: 'Sí, cerrar sesión'
    });
    if (!confirmed) return;

    await TcnoAuth.logout({
      redirectTo: new URL('./index.html', profilePageUrl).href
    });
  });

  document.querySelector('[data-register-close]')?.addEventListener('click', () => {
    setModalVisibility(false);
  });

  document.querySelector('[data-login-close]')?.addEventListener('click', () => {
    setLoginModalVisibility(false);
  });

  registerModal.addEventListener('click', (event) => {
    if (event.target === registerModal) {
      setModalVisibility(false);
    }
  });

  loginModal?.addEventListener('click', (event) => {
    if (event.target === loginModal) {
      setLoginModalVisibility(false);
    }
  });

  document.querySelectorAll('[data-password-toggle]').forEach((button) => {
    button.addEventListener('click', () => {
      const input = document.getElementById(button.dataset.passwordToggle);
      if (!input) {
        return;
      }
      const shouldShow = input.type === 'password';
      input.type = shouldShow ? 'text' : 'password';
      button.setAttribute('aria-label', shouldShow ? 'Ocultar contraseña' : 'Mostrar contraseña');
      button.innerHTML = `<i data-lucide="${shouldShow ? 'eye' : 'eye-off'}" aria-hidden="true"></i>`;
      if (typeof lucide !== 'undefined' && lucide.createIcons) {
        lucide.createIcons();
      }
    });
  });

  registerForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const formData = new FormData(registerForm);
    const user = {
      name: String(formData.get('name') || '').trim(),
      email: TcnoAuth.normalizeEmail(formData.get('email')),
      telefono: String(formData.get('telefono') || '').trim(),
      password: String(formData.get('password') || ''),
      passwordConfirmation: String(formData.get('passwordConfirmation') || ''),
      terms: formData.get('terms') === 'on'
    };
    const errors = validateRegistration(user);
    renderRegistrationErrors(registerForm, errors);

    if (Object.keys(errors).length > 0) {
      return;
    }

    const submitBtn = registerForm.querySelector('.tcno-register-submit');
    const statusEl = registerForm.querySelector('[data-register-status]');
    const originalLabel = submitBtn?.textContent || 'Crear cuenta';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Creando cuenta...';
    }

    try {
      await TcnoAuth.register({
        nombreCompleto: user.name,
        correoElectronico: user.email,
        contrasena: user.password,
        telefono: user.telefono
      });
      registerForm.reset();
      showAccountToast('Cuenta creada correctamente. Ahora puedes iniciar sesión.', () => {
        setModalVisibility(false);
        setLoginModalVisibility(true);
      });
    } catch (error) {
      const fieldMap = {
        nombreCompleto: 'name',
        correoElectronico: 'email',
        contrasena: 'password',
        telefono: 'telefono'
      };
      const mappedErrors = {};
      if (error.fieldErrors) {
        Object.entries(error.fieldErrors).forEach(([field, msg]) => {
          mappedErrors[fieldMap[field] || field] = msg;
        });
      }
      renderRegistrationErrors(registerForm, mappedErrors);
      if (statusEl) {
        statusEl.textContent = error.message || 'No se pudo completar el registro.';
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = originalLabel;
      }
    }
  });

  loginForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const formData = new FormData(loginForm);
    const credentials = {
      email: TcnoAuth.normalizeEmail(formData.get('email')),
      password: String(formData.get('password') || '')
    };
    const errors = validateLogin(credentials);
    renderRegistrationErrors(loginForm, errors);

    if (Object.keys(errors).length > 0) {
      return;
    }

    const submitBtn = loginForm.querySelector('.tcno-register-submit');
    const statusEl = loginForm.querySelector('[data-login-status]');
    const originalLabel = submitBtn?.textContent || 'Iniciar sesión';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Validando...';
    }

    try {
      const session = await TcnoAuth.login({
        correoElectronico: credentials.email,
        contrasena: credentials.password
      });
      const loggedUser = session?.usuario;
      loginForm.reset();
      syncNavbarAuthState();

      let pendingRedirect = '';
      try {
        pendingRedirect = sessionStorage.getItem('tcno_auth_redirect') || '';
        sessionStorage.removeItem('tcno_auth_redirect');
      } catch {
        pendingRedirect = '';
      }

      if (pendingRedirect && !pendingRedirect.includes('auth=login')) {
        showAccountToast(`¡Bienvenido(a), ${loggedUser?.nombreCompleto || ''}!`);
        window.setTimeout(() => {
          window.location.href = pendingRedirect;
        }, 700);
        return;
      }

      if (loggedUser?.rol === 'admin') {
        showAccountToast(`¡Bienvenido(a), ${loggedUser.nombreCompleto}! Redirigiendo al panel...`);
        window.setTimeout(() => {
          window.location.href = adminDashboardUrl;
        }, 900);
        return;
      }

      showAccountToast(`¡Bienvenido(a), ${loggedUser?.nombreCompleto || ''}!`, () => {
        setLoginModalVisibility(false);
        accountToggle.focus();
      });
    } catch (error) {
      renderRegistrationErrors(loginForm, {});
      if (statusEl) {
        statusEl.textContent = error.message || 'Credenciales inválidas.';
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = originalLabel;
      }
    }
  });

  document.addEventListener('click', (event) => {
    if (!accountMenu.hidden && !accountMenu.parentElement.contains(event.target)) {
      setAccountMenuVisibility(false);
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      setAccountMenuVisibility(false);
      setModalVisibility(false);
      setLoginModalVisibility(false);
    }
  });
}

function validateLogin(credentials) {
  const errors = {};
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(credentials.email)) {
    errors.email = 'Ingresa un correo electrónico válido.';
  }
  const passwordError = validatePassword(credentials.password);
  if (passwordError) {
    errors.password = passwordError;
  }
  return errors;
}

function validatePassword(password) {
  const requirements = [];
  if (password.length < 8) {
    requirements.push('mínimo 8 caracteres');
  }
  if (!/[0-9]/.test(password)) {
    requirements.push('al menos un número');
  }
  if (!/[A-Z]/.test(password)) {
    requirements.push('al menos una letra mayúscula');
  }
  return requirements.length
    ? `La contraseña debe tener ${requirements.join(', ')}.`
    : '';
}

function validateRegistration(user) {
  const errors = {};
  if (user.name.length < 3 || !user.name.includes(' ')) {
    errors.name = 'Ingresa tu nombre y apellido.';
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email)) {
    errors.email = 'Ingresa un correo electrónico válido.';
  }
  if (user.telefono && (user.telefono.length > 25 || !/^[+0-9()\s-]{7,25}$/.test(user.telefono))) {
    errors.telefono = 'Ingresa un número de teléfono válido (7 a 25 caracteres).';
  }
  const passwordError = validatePassword(user.password);
  if (passwordError) {
    errors.password = passwordError;
  }
  if (user.password !== user.passwordConfirmation) {
    errors.passwordConfirmation = 'Las contraseñas no coinciden.';
  }
  if (!user.terms) {
    errors.terms = 'Debes aceptar los Términos y Condiciones.';
  }
  return errors;
}

function renderRegistrationErrors(form, errors) {
  form.querySelectorAll('.tcno-register-error').forEach((errorElement) => {
    const field = errorElement.dataset.errorFor;
    errorElement.textContent = errors[field] || '';
  });
  const statusElement = form.querySelector('[data-register-status], [data-login-status]');
  if (statusElement) {
    statusElement.textContent = '';
  }
}

document.addEventListener('DOMContentLoaded', () => {
  loadComponents()
    .then(initializeComponents)
    .catch((error) => {
      console.error('Error al cargar los componentes de interfaz:', error);
    });
});
