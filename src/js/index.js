import { cargarProductos, cargarMaestros, OPCIONES } from './Administrador/productos.js?v=20261207-02';

const catalog = document.querySelector('#productos');
const grid = catalog.querySelector('[data-products]');
const status = catalog.querySelector('[data-catalog-status]');
const title = catalog.querySelector('h2');
const search = catalog.querySelector('input');
const announcement = document.querySelector('[data-announcement]');
const filter = { mode: 'featured', value: '', query: '' };
const money = new Intl.NumberFormat('es-CO', {
  style: 'currency', currency: 'COP', maximumFractionDigits: 0,
});
const fold = (value) => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
const productKey = (product) => String(product.id ?? product.sku ?? [product.brand, product.name].filter(Boolean).join(':'));
let products = [];
let catalogState = 'loading';
let createCatalogCard;
let lastLoadError = '';

function saved(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function persist(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Mantener la sesión utilizable si el navegador restringe localStorage.
  }
}

const cartKey = 'tcnocenter:inicio:cart';
const favoritesKey = window.TcnoFavorites?.storageKey ?? 'tcno_catalog_favorites';
const savedCart = saved(cartKey, []);
const savedFavorites = window.TcnoFavorites?.getIds() ?? saved(favoritesKey, []);
const cart = new Map(Array.isArray(savedCart)
  ? savedCart.filter((entry) => Array.isArray(entry) && entry[1]?.quantity > 0)
  : []);
const favorites = new Set(savedFavorites);

function assetUrl(value, base) {
  if (typeof value !== 'string' || !value.trim()) return '';
  const trimmed = value.trim();
  if (/^(data:|https?:|blob:)/i.test(trimmed)) return trimmed;
  try {
    const normalized = trimmed.startsWith('src/')
      ? `../${trimmed.slice(4)}`
      : trimmed.startsWith('/src/')
        ? `../${trimmed.slice(5)}`
        : trimmed;
    const url = new URL(normalized, base);
    return ['http:', 'https:', 'file:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

function normalizeProduct(product, base) {
  const price = Number(product.price ?? product.precioDesde ?? product.precio ?? 0);
  const previousPrice = product.previousPrice ?? product.oldPrice ?? product.precioAnterior ?? null;
  return {
    ...product,
    price,
    oldPrice: previousPrice != null ? Number(previousPrice) : null,
    image: assetUrl(product.image ?? product.imagenPrincipal ?? product.imagen, base),
    url: assetUrl(product.url, base),
    specs: Array.isArray(product.specs) ? product.specs : [],
    variants: Array.isArray(product.variants)
      ? product.variants.filter((variant) => variant?.name)
        .map((variant) => ({ ...variant, image: assetUrl(variant.image, base) }))
        .filter((variant) => variant.image)
      : [],
  };
}

function syncHomeBrands() {
  const brandsList = document.getElementById('home-brands-list');
  if (!brandsList || !Array.isArray(OPCIONES.marcasDetalle) || !OPCIONES.marcasDetalle.length) return;

  const existingNames = new Set(
    Array.from(brandsList.querySelectorAll('a.categoria-item')).map((link) =>
      fold(link.getAttribute('aria-label') || link.textContent)
    )
  );

  OPCIONES.marcasDetalle.forEach((marca) => {
    const nombre = String(marca?.nombre || '').trim();
    if (!nombre || marca?.estado === false || existingNames.has(fold(nombre))) return;

    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = `catalogo.html?marca=${encodeURIComponent(nombre)}`;
    a.className = 'categoria-item';
    a.setAttribute('aria-label', nombre);

    if (marca.extra) {
      const img = document.createElement('img');
      img.src = assetUrl(marca.extra, document.baseURI);
      img.alt = '';
      img.hidden = true;
      const span = document.createElement('span');
      span.textContent = nombre;
      img.addEventListener('load', () => {
        if (img.naturalWidth) {
          img.hidden = false;
          span.hidden = true;
        }
      }, { once: true });
      a.append(img, span);
    } else {
      const span = document.createElement('span');
      span.textContent = nombre;
      a.append(span);
    }

    li.append(a);
    brandsList.append(li);
    existingNames.add(fold(nombre));
  });
}

function renderProducts() {
  const query = fold(filter.query);
  const visible = products.filter((product) => {
    if (query && !fold([product.name, product.brand].join(' ')).includes(query)) return false;
    if (filter.mode === 'category') {
      const categories = product.categories ?? [product.category];
      return (Array.isArray(categories) ? categories : [categories]).some((category) => fold(category) === fold(filter.value));
    }
    return true;
  });

  const bestSellers = visible.filter((product) => product.bestSeller === true);
  const featured = bestSellers.length ? bestSellers : visible.filter((product) => product.featured === true);
  const ranked = visible.some((product) => Number.isFinite(product.sold))
    ? [...visible].sort((a, b) => (Number(b.sold) || 0) - (Number(a.sold) || 0))
    : featured.length ? featured : visible;
  const displayed = filter.mode === 'featured' && !query
    ? ranked.slice(0, 10)
    : visible;

  title.textContent = {
    featured: 'Más vendidos', all: 'Todos los productos',
    category: filter.value,
  }[filter.mode];

  const cards = displayed.flatMap((product) => {
    if (createCatalogCard) {
      try {
        return [createCatalogCard(product.catalogRecord)];
      } catch (error) {
        console.warn('No se pudo crear la ficha de', product.name, error);
      }
    }
    if (!customElements.get('product-card')) return [];
    const card = document.createElement('product-card');
    card.setAttribute('variant', 'inicio');
    card.product = {
      ...product,
      price: Number(product.price),
      previousPrice: Number(product.previousPrice ?? product.oldPrice),
      badge: typeof product.badge === 'string' ? { text: product.badge } : product.badge,
      favorite: favorites.has(productKey(product)),
    };
    return [card];
  });
  grid.replaceChildren(...cards);

  status.hidden = cards.length > 0;
  grid.closest('[data-home-carousel]').hidden = !status.hidden;
  grid.scrollLeft = 0;
  if (status.hidden) {
    status.textContent = '';
  } else if (catalogState === 'loading') {
    status.textContent = 'Cargando productos…';
  } else if (catalogState === 'error') {
    status.replaceChildren();
    const msg = document.createElement('span');
    msg.textContent = lastLoadError || 'El catálogo no está disponible en este momento. ';
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'home-button ms-2';
    retryBtn.textContent = 'Reintentar';
    retryBtn.addEventListener('click', () => {
      catalogState = 'loading';
      renderProducts();
      window.reloadCatalogProducts?.({ force: true });
      void loadCatalog({ force: true });
    });
    status.append(msg, retryBtn);
  } else if (displayed.length) {
    status.textContent = 'No se pudieron mostrar las fichas del catálogo.';
  } else {
    status.textContent = 'No hay productos que coincidan con esta selección.';
  }
}

async function loadCatalog({ force = false } = {}) {
  try {
    lastLoadError = '';
    const base = document.baseURI;

    await cargarMaestros({ force }).catch(() => OPCIONES);
    syncHomeBrands();

    let sharedProducts = null;
    if (window.catalogProductsReady) {
      await window.catalogProductsReady;
      sharedProducts = window.catalogProducts;
    }

    const data = sharedProducts ?? await cargarProductos({ force });
    const records = Array.isArray(data) ? data : data?.products;
    if (!Array.isArray(records)) throw new TypeError('El catálogo debe contener una lista de productos.');

    if (sharedProducts != null && typeof window.createProductCard === 'function') {
      const response = await fetch(new URL('../components/product-card.html', document.baseURI));
      if (!response.ok) throw new Error(`Plantilla HTTP ${response.status}`);
      const markup = new DOMParser().parseFromString(await response.text(), 'text/html');
      const template = markup.querySelector('#tcno-product-card-template');
      if (!template) throw new Error('No se encontró la plantilla compartida de productos.');
      createCatalogCard = (record) => {
        const card = window.createProductCard(record, template);
        window.decorateCatalogCard?.(card, record);
        return card;
      };
    } else {
      await import('./product-card.js');
    }

    products = records
      .filter((record) => record && (createCatalogCard
        || (typeof (record.name ?? record.nombre) === 'string'
          && (record.name ?? record.nombre).trim()
          && Number.isFinite(Number(record.price ?? record.precio))
          && Number(record.price ?? record.precio) >= 0)))
      .map((record) => normalizeProduct({
        ...record,
        name: record.name ?? record.nombre,
        brand: record.brand ?? record.marca,
        sold: record.sold == null || record.sold === '' ? undefined : Number(record.sold),
        catalogRecord: record,
      }, base));

    catalogState = 'ready';
    renderSpotlight(products.find((product) => product.spotlight === true));
    renderProducts();
  } catch (error) {
    products = [];
    catalogState = 'error';
    lastLoadError = error?.message ? `${error.message} ` : 'El catálogo no está disponible en este momento. ';
    console.warn('No se pudo cargar el catálogo de TCNOCENTER desde la API.', error);
    renderProducts();
  }
}

function showProducts(mode, value = '') {
  filter.mode = mode;
  filter.value = value;
  filter.query = search.value = '';
  renderProducts();
}

document.querySelectorAll('.home-view [data-category]').forEach((link) => {
  link.addEventListener('click', () => showProducts('category', link.dataset.category));
});

document.querySelectorAll('.home-view [data-home-carousel]').forEach((carousel) => {
  const track = carousel.querySelector('[tabindex="0"]');
  const step = () => carousel.classList.contains('categorias-carousel') ? 300 : track.clientWidth;
  const behavior = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
  carousel.querySelector('[data-carousel-prev]').addEventListener('click', () => {
    track.scrollBy({ left: -step(), behavior: behavior() });
  });
  carousel.querySelector('[data-carousel-next]').addEventListener('click', () => {
    track.scrollBy({ left: step(), behavior: behavior() });
  });
});

document.querySelectorAll('.home-brands img').forEach((logo) => {
  function showLogo() {
    logo.hidden = false;
    logo.nextElementSibling.hidden = true;
  }

  logo.addEventListener('load', showLogo, { once: true });
  if (logo.complete && logo.naturalWidth) showLogo();
});

catalog.querySelector('[data-search]')?.addEventListener('click', () => {
  search.closest('label').hidden = false;
  showProducts('all');
  search.focus();
});
search.addEventListener('input', () => {
  filter.query = search.value;
  renderProducts();
});

grid.addEventListener('favorite-change', ({ detail }) => {
  const key = productKey(detail.product);
  if (detail.favorite) favorites.add(key);
  else favorites.delete(key);
  if (window.TcnoFavorites) window.TcnoFavorites.setIds(favorites);
  else persist(favoritesKey, [...favorites]);
  announcement.textContent = detail.favorite
    ? `${detail.product.name} añadido a favoritos.` : `${detail.product.name} eliminado de favoritos.`;
});

function syncFavorites(ids) {
  const updatedFavorites = Array.isArray(ids)
    ? ids
    : window.TcnoFavorites?.getIds() ?? saved(favoritesKey, []);
  favorites.clear();
  Array.from(updatedFavorites)
    .filter((id) => typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id)))
    .forEach((id) => favorites.add(String(id)));

  grid.querySelectorAll('product-card').forEach((card) => {
    if (!card.product) return;
    card.product = {
      ...card.product,
      favorite: favorites.has(productKey(card.product)),
    };
  });
  grid.querySelectorAll('[data-product]').forEach((card) => {
    const button = card.querySelector('[data-favorite]');
    if (!button) return;

    const isFavorite = favorites.has(String(card.dataset.id));
    const name = card.querySelector('[data-product-name]')?.textContent.trim() || 'este producto';
    button.setAttribute('aria-pressed', String(isFavorite));
    button.setAttribute(
      'aria-label',
      `${isFavorite ? 'Quitar' : 'Agregar'} ${name} ${isFavorite ? 'de' : 'a'} favoritos`
    );
  });
}

window.addEventListener('tcno:favorites-changed', (event) => {
  syncFavorites(event.detail?.ids);
});

window.addEventListener('storage', (event) => {
  if (event.key !== favoritesKey) return;
  syncFavorites();
});

const cartDialog = document.querySelector('[data-cart-dialog]');

function renderCart() {
  let count = 0;
  let total = 0;
  const items = [...cart].map(([key, item]) => {
    count += item.quantity;
    total += item.quantity * item.price;
    const row = document.createElement('li');
    row.textContent = `${item.name} × ${item.quantity} · ${money.format(item.price * item.quantity)}`;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Quitar';
    remove.setAttribute('aria-label', `Quitar una unidad de ${item.name}`);
    remove.addEventListener('click', () => {
      if (item.quantity === 1) cart.delete(key);
      else item.quantity -= 1;
      persist(cartKey, [...cart]);
      renderCart();
      (cartDialog.querySelector('[data-cart-items] button') ?? cartDialog.querySelector('form button')).focus();
    });
    row.append(remove);
    return row;
  });
  cartDialog.querySelector('[data-cart-items]').replaceChildren(...items);
  cartDialog.querySelector('[data-cart-total]').textContent = count ? `Total ${money.format(total)}` : 'Tu carrito está vacío.';
  const cartCount = catalog.querySelector('[data-cart-count]');
  if (cartCount) cartCount.textContent = count;
}

grid.addEventListener('add-to-cart', ({ detail: { product } }) => {
  const key = productKey(product);
  cart.set(key, { name: product.name, price: product.price, quantity: (cart.get(key)?.quantity ?? 0) + 1 });
  persist(cartKey, [...cart]);
  renderCart();
  announcement.textContent = `${product.name} añadido al carrito.`;
});

catalog.querySelector('[data-open-cart]')?.addEventListener('click', () => cartDialog.showModal());
document.querySelector('[data-open-faq]').addEventListener('click', () => document.querySelector('[data-faq-dialog]').showModal());

function renderSpotlight(product) {
  if (!product) return;
  const section = document.querySelector('[data-spotlight]');
  const photo = section.querySelector('img');
  const variants = section.querySelector('[data-variants]');
  const link = section.querySelector('[data-spotlight-link]');
  function setPhoto(src, alt) {
    if (src) photo.src = src;
    else photo.removeAttribute('src');
    photo.hidden = !src;
    photo.alt = alt;
  }

  setPhoto(product.image, product.imageAlt ?? product.name);
  section.querySelector('h2').textContent = product.name;
  section.querySelector('[data-spotlight-description]').textContent = product.description ?? '';
  section.querySelector('[data-spotlight-specs]').replaceChildren(...product.specs.map((spec) => {
    const item = document.createElement('li');
    item.textContent = spec;
    return item;
  }));
  if (product.url) link.href = product.url;
  else link.addEventListener('click', () => {
    filter.mode = 'all';
    search.closest('label').hidden = false;
    filter.query = search.value = product.name;
    renderProducts();
  });
  const buttons = product.variants.map((variant) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', variant.name);
    button.setAttribute('aria-pressed', 'false');
    const thumbnail = document.createElement('img');
    thumbnail.src = variant.image;
    thumbnail.alt = '';
    button.append(thumbnail);
    button.addEventListener('click', () => {
      buttons.forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
      setPhoto(variant.image, `${product.name}, ${variant.name}`);
    });
    return button;
  });
  variants.replaceChildren(...buttons);
  section.hidden = false;
}

const slides = [
  ['Innovación en movimiento', 'Tecnología que ', 'Diseño, potencia y experiencias que elevan tu día a día.', 'Explorar colección', 'catalogo.html', 'se siente.'],
  ['Nuevas ofertas', 'Grandes marcas', 'Descubre promociones en tecnología premium.', 'Ver ofertas', 'catalogo.html?ofertas=1'],
  ['Categorías', 'Encuentra tu tecnología', 'Explora celulares de gama alta, fotografía, rendimiento y precios accesibles.', 'Explorar categorías', '#categorias'],
];
const hero = document.querySelector('.home-hero');
const dots = [...hero.querySelectorAll('.home-dots button')];
let currentSlide = 0;

function setHeroSlide(index) {
  currentSlide = (index + slides.length) % slides.length;
  const [kicker, heading, description, label, href, accent = '.'] = slides[currentSlide];
  hero.dataset.slide = currentSlide;
  hero.querySelector('[data-hero-kicker]').textContent = kicker;
  hero.querySelector('[data-hero-title]').textContent = heading;
  hero.querySelector('[data-hero-accent]').textContent = accent;
  hero.querySelector('[data-hero-description]').textContent = description;
  const link = hero.querySelector('[data-hero-link]');
  link.href = href;
  link.firstElementChild.textContent = label;
  dots.forEach((button, idx) => button.setAttribute('aria-pressed', String(idx === currentSlide)));
}

dots.forEach((dot, index) => {
  dot.addEventListener('click', () => setHeroSlide(index));
});

let touchStartX = 0;
let touchStartY = 0;
hero.addEventListener('touchstart', (event) => {
  touchStartX = event.changedTouches[0].clientX;
  touchStartY = event.changedTouches[0].clientY;
}, { passive: true });
hero.addEventListener('touchend', (event) => {
  const dx = event.changedTouches[0].clientX - touchStartX;
  const dy = event.changedTouches[0].clientY - touchStartY;
  if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) {
    setHeroSlide(dx < 0 ? currentSlide + 1 : currentSlide - 1);
  }
}, { passive: true });

const icons = {
  search: 'M21 21l-4.4-4.4M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  cart: 'M2 3h3l2.4 10.6a2 2 0 0 0 2 1.6H18a2 2 0 0 0 2-1.6L22 6H6M11 20a1.7 1.7 0 1 1-3.4 0 1.7 1.7 0 0 1 3.4 0ZM20 20a1.7 1.7 0 1 1-3.4 0 1.7 1.7 0 0 1 3.4 0Z',
  truck: 'M1 5h13v12H1m13-9h5l4 4v5h-9M7 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm13 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM1 9h7M1 13h5',
  shield: 'M12 22s9-4 9-12V5l-9-3-9 3v5c0 8 9 12 9 12ZM8 11l3 3 5-5',
  card: 'M2 7a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2ZM2 9h20M5 15h4',
  headset: 'M3 13v-2a9 9 0 0 1 18 0v2M3 13h3v6H3a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1Zm15 0h3a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-3Zm3 6c0 3-4 3-8 3',
  layers: 'm12 2 10 5-10 5L2 7Zm-10 10 10 5 10-5M2 17l10 5 10-5',
  award: 'M18 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0ZM7 12l-4 8 4-1 2 3 3-8m1 0 3 8 2-3 3 1-4-8',
  help: 'M22 11a10 10 0 0 1-15 9l-5 2 2-5a10 10 0 1 1 18-6ZM9 8a3 3 0 0 1 6 0c0 2-3 2-3 4m0 4h.01',
};
document.querySelectorAll('.home-view [data-icon]').forEach((element) => {
  element.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[element.dataset.icon]}"/></svg>`;
});

renderCart();
loadCatalog();
