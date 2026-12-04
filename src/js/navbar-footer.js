// ============================================================================
// navbar-footer.js — Carga e inicializa los componentes compartidos
// ============================================================================

const currentScriptUrl = new URL(document.currentScript.src);
const componentsBaseUrl = new URL('../components/', currentScriptUrl);
const componentCacheVersion = currentScriptUrl.searchParams.get('v');
const adminDashboardUrl = new URL('../html/Administrador/admin_dashboard.html', document.currentScript.src).href;
const favoritesProductsModuleUrl = new URL('../js/Administrador/productos.js', document.currentScript.src).href;
const fallbackProductImageUrl = new URL('../assets/images/movil.png', document.currentScript.src).href;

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

// Credencial semilla de Administradora (pre-cargada en localStorage)
const SEED_ADMIN_USER = {
  name: 'Admin Tcnocenter',
  email: 'admin@tcnocenter.com',
  password: 'Admin1234',
  role: 'admin',
  terms: true,
  createdAt: '2026-01-01T00:00:00.000Z'
};

function ensureSeedUsers() {
  try {
    const stored = JSON.parse(localStorage.getItem('tcnoUsers') || '[]');
    const users = Array.isArray(stored) ? stored : [];
    const existingIndex = users.findIndex(
      (u) => String(u.email || '').toLowerCase() === SEED_ADMIN_USER.email
    );
    if (existingIndex === -1) {
      users.unshift(SEED_ADMIN_USER);
    } else {
      users[existingIndex] = { ...users[existingIndex], ...SEED_ADMIN_USER };
    }
    localStorage.setItem('tcnoUsers', JSON.stringify(users));
    return users;
  } catch {
    return [SEED_ADMIN_USER];
  }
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
  const Modal = window.bootstrap?.Modal;

  if (!modalElement || !titleElement || !messageElement || !confirmButton || !Modal) {
    console.error('No se pudo inicializar el modal Bootstrap; se usará la confirmación nativa como respaldo.');
    window.TcnoConfirm = ({ message }) => Promise.resolve(window.confirm(message));
    return;
  }

  const modal = Modal.getOrCreateInstance(modalElement);
  let resolveConfirmation;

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

function initializeAccountRegistration() {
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

  ensureSeedUsers();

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

  const showAccountToast = (message, afterDismiss = () => { }) => {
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

  window.addEventListener('tcno:cart-checkout', () => {
    let currentUser = null;
    const storedSession = localStorage.getItem('tcnoCurrentUser');

    if (storedSession) {
      try {
        const parsedSession = JSON.parse(storedSession);
        if (typeof parsedSession?.email === 'string' && parsedSession.email.trim()) {
          currentUser = parsedSession;
        }
      } catch (error) {
        console.error('No se pudo leer la sesión actual:', error);
      }
    }

    window.TcnoCart.close();
    if (!currentUser) {
      setLoginModalVisibility(true);
      return;
    }

    showAccountToast(
      '¡Gracias por tu compra! Nos pondremos en contacto contigo cuando tu pedido esté listo.'
    );
    window.TcnoCart.clear();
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

  registerForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(registerForm);
    const user = {
      name: String(formData.get('name') || '').trim(),
      email: String(formData.get('email') || '').trim().toLowerCase(),
      password: String(formData.get('password') || ''),
      passwordConfirmation: String(formData.get('passwordConfirmation') || ''),
      terms: formData.get('terms') === 'on'
    };
    const errors = validateRegistration(user);
    renderRegistrationErrors(registerForm, errors);

    if (Object.keys(errors).length > 0) {
      return;
    }

    const users = ensureSeedUsers();
    if (users.some((storedUser) => storedUser.email === user.email)) {
      renderRegistrationErrors(registerForm, { email: 'Este correo ya está registrado.' });
      return;
    }

    users.push({ ...user, role: 'user', createdAt: new Date().toISOString() });
    localStorage.setItem('tcnoUsers', JSON.stringify(users));
    registerForm.reset();
    showAccountToast('Cuenta creada correctamente.', () => {
      setModalVisibility(false);
      setLoginModalVisibility(true);
    });
  });

  loginForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(loginForm);
    const credentials = {
      email: String(formData.get('email') || '').trim().toLowerCase(),
      password: String(formData.get('password') || '')
    };
    const errors = validateLogin(credentials);
    renderRegistrationErrors(loginForm, errors);

    if (Object.keys(errors).length > 0) {
      return;
    }

    const users = ensureSeedUsers();
    const matchedUser = users.find((storedUser) => storedUser.email === credentials.email);

    if (!matchedUser) {
      renderRegistrationErrors(loginForm, { email: 'No encontramos una cuenta con este correo.' });
      return;
    }

    if (matchedUser.password !== credentials.password) {
      renderRegistrationErrors(loginForm, { password: 'La contraseña ingresada es incorrecta.' });
      return;
    }

    const isAdmin =
      matchedUser.role === 'admin' || matchedUser.email === SEED_ADMIN_USER.email;

    localStorage.setItem(
      'tcnoCurrentUser',
      JSON.stringify({
        name: matchedUser.name,
        email: matchedUser.email,
        role: matchedUser.role || 'user',
        loggedInAt: new Date().toISOString()
      })
    );
    loginForm.reset();

    if (isAdmin) {
      showAccountToast(`¡Bienvenido(a), ${matchedUser.name}! Redirigiendo al panel...`);
      window.setTimeout(() => {
        window.location.href = adminDashboardUrl;
      }, 900);
      return;
    }

    showAccountToast(`¡Bienvenido(a), ${matchedUser.name}!`, () => {
      setLoginModalVisibility(false);
      accountToggle.focus();
    });
  });

  loginForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(loginForm);
    const credentials = {
      email: String(formData.get('email') || '').trim().toLowerCase(),
      password: String(formData.get('password') || '')
    };
    const errors = validateLogin(credentials);
    renderRegistrationErrors(loginForm, errors);

    if (Object.keys(errors).length > 0) {
      return;
    }

    const users = JSON.parse(localStorage.getItem('tcnoUsers') || '[]');
    const matchedUser = users.find((storedUser) => storedUser.email === credentials.email);

    if (!matchedUser) {
      renderRegistrationErrors(loginForm, { email: 'No encontramos una cuenta con este correo.' });
      return;
    }

    if (matchedUser.password !== credentials.password) {
      renderRegistrationErrors(loginForm, { password: 'La contraseña ingresada es incorrecta.' });
      return;
    }

    localStorage.setItem(
      'tcnoCurrentUser',
      JSON.stringify({
        name: matchedUser.name,
        email: matchedUser.email,
        loggedInAt: new Date().toISOString()
      })
    );
    loginForm.reset();
    const statusElement = loginForm.querySelector('[data-login-status]');
    if (statusElement) {
      statusElement.textContent = 'Sesión iniciada correctamente.';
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
