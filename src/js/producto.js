// ============================================================================
// producto.js — Detalle de producto conectado a la API REST:
//   - GET  /api/v1/productos/{id}          (variantes combinadas en cascada)
//   - GET  /api/v1/productos/{id}/resenas  (reseñas publicadas + promedio)
//   - POST /api/v1/productos/{id}/resenas  (envío autenticado con JWT)
// ============================================================================

import TcnoAuth from './auth.js';
import {
  obtenerDetalleProducto,
  cargarMaestros,
  listarResenasProducto,
  crearResenaProducto,
  OPCIONES
} from './Administrador/productos.js?v=20261207-02';

const FALLBACK_IMAGE = new URL('../assets/images/movil.png', window.location.href).href;

function formatCurrency(price) {
  return `$${Number(price || 0).toLocaleString('es-CO')}`;
}

function formatStorage(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return '';
  return num >= 1024 ? `${num / 1024} TB` : `${num} GB`;
}

function formatDate(isoDate) {
  if (!isoDate) return '';
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat('es-CO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }).format(parsed);
}

function renderStars(rating) {
  const safeRating = Math.max(0, Math.min(5, Number(rating) || 0));
  const full = Math.floor(safeRating);
  const half = safeRating - full >= 0.4;
  let html = '';
  for (let i = 0; i < 5; i += 1) {
    if (i < full) html += '<span class="is-full">★</span>';
    else if (i === full && half) html += '<span class="is-half">★</span>';
    else html += '<span class="is-empty">★</span>';
  }
  return html;
}

function resolveImageUrl(src) {
  if (!src) return FALLBACK_IMAGE;
  const trimmed = String(src).trim();
  if (!trimmed) return FALLBACK_IMAGE;
  if (/^(data:|https?:|blob:)/i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('src/')) {
    return new URL(`../${trimmed.slice(4)}`, window.location.href).href;
  }
  if (trimmed.startsWith('/src/')) {
    return new URL(`../${trimmed.slice(5)}`, window.location.href).href;
  }
  try {
    return new URL(trimmed, window.location.href).href;
  } catch {
    return FALLBACK_IMAGE;
  }
}

function getQueryParams() {
  const params = new URLSearchParams(window.location.search);
  const rawId = params.get('id');
  const id = rawId != null && rawId !== '' ? Number(rawId) : null;
  return {
    id: Number.isFinite(id) && id > 0 ? id : null,
    color: (params.get('color') || '').trim(),
    storage: Number(params.get('almacenamiento') || 0) || null,
    ram: Number(params.get('ram') || 0) || null,
    varianteId: Number(params.get('variante') || 0) || null
  };
}

function showStatus(message, { showBack = true, onRetry = null } = {}) {
  const status = document.querySelector('[data-product-status]');
  const shell = document.querySelector('[data-product-shell]');
  const msg = document.querySelector('[data-status-message]');
  if (shell) shell.hidden = true;
  if (status) {
    status.hidden = false;
    if (msg) {
      msg.replaceChildren();
      const span = document.createElement('span');
      span.textContent = message;
      msg.append(span);
      if (typeof onRetry === 'function') {
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'tcno-btn-outline ms-2';
        retryBtn.textContent = 'Reintentar';
        retryBtn.addEventListener('click', onRetry);
        msg.append(retryBtn);
      }
    }
    const back = status.querySelector('a');
    if (back) back.hidden = !showBack;
  }
}

function buildCopy(detalle, activeVariant) {
  const brand = String(detalle.marca || '').trim();
  const model = String(detalle.modelo || detalle.nombre || '').trim();
  const name = detalle.nombre
    ? String(detalle.nombre).trim()
    : (brand && model.toLowerCase().startsWith(brand.toLowerCase()) ? model : `${brand} ${model}`.trim());

  const storageLabel = formatStorage(activeVariant?.almacenamiento);
  const ramLabel = activeVariant?.ram ? `${activeVariant.ram} GB de RAM` : '';
  const capacityPhrase = [storageLabel, ramLabel].filter(Boolean).join(' y ');

  const desc =
    detalle.descripcion ||
    `${name}${capacityPhrase ? ` con ${capacityPhrase}` : ''}. Diseño moderno, alto rendimiento y respaldo oficial de ${brand || 'tcnocenter'}. Ideal para productividad, fotografía y entretenimiento diario.`;

  const details =
    `El ${name} integra pantalla ${detalle.pantalla || 'de alta definición'}` +
    `${detalle.camaraPrincipal ? `, cámara principal de ${detalle.camaraPrincipal} MP` : ''}` +
    `${detalle.os ? ` y sistema operativo ${detalle.os}` : ''}. ` +
    `Selecciona la combinación de almacenamiento, RAM y color para consultar disponibilidad y precio exactos en tiempo real.`;

  const packaging =
    `Caja original ${brand || 'sellada'}, cable de datos/carga USB-C, herramienta para tarjeta SIM, documentación oficial y factura electrónica de tcnocenter.`;

  const shipping =
    `Despachos asegurados a todo Colombia mediante ServiEntrega o Coordinadora, o recogida sin costo en nuestra tienda (C. C. Avenida Chile, Bogotá). Puedes consultar las tarifas exactas en el checkout y hacer seguimiento desde «Mis pedidos».`;

  return { name, desc, details, packaging, shipping };
}

function buildSpecsMap(detalle, activeVariant, allColors) {
  const specs = {};
  if (detalle.marca) specs.Marca = detalle.marca;
  if (detalle.modelo) specs.Modelo = detalle.modelo;
  const sku = activeVariant?.skuVariante || detalle.sku;
  if (sku) specs.SKU = sku;
  if (activeVariant?.almacenamiento) specs.Almacenamiento = formatStorage(activeVariant.almacenamiento);
  if (activeVariant?.ram) specs['Memoria RAM'] = `${activeVariant.ram} GB`;
  if (detalle.pantalla) specs.Pantalla = detalle.pantalla;
  if (detalle.camaraPrincipal != null) specs['Cámara principal'] = `${detalle.camaraPrincipal} MP`;
  specs['Sistema operativo'] =
    detalle.os ||
    (detalle.marca === 'Apple' ? 'iOS' : detalle.marca === 'Huawei' ? 'HarmonyOS' : 'Android');
  if (activeVariant?.color?.nombre) {
    specs['Color seleccionado'] = activeVariant.color.nombre;
  } else if (allColors.length) {
    specs['Colores disponibles'] = allColors.map((c) => c.nombre).join(', ');
  }
  const stockActual = Number(activeVariant?.stock ?? detalle.stockTotal ?? 0);
  specs.Disponibilidad = stockActual > 0
    ? `${stockActual} ${stockActual === 1 ? 'unidad disponible' : 'unidades disponibles'}`
    : 'Agotado en esta combinación';
  specs.Garantía = '12 meses oficial';
  specs.Condición = 'Nuevo · Original';
  return specs;
}

function activateTab(targetName) {
  document.querySelectorAll('[data-tab]').forEach((t) => {
    const active = t.dataset.tab === targetName;
    t.classList.toggle('is-active', active);
    t.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('[data-panel]').forEach((panel) => {
    const active = panel.dataset.panel === targetName;
    panel.classList.toggle('is-active', active);
    panel.hidden = !active;
  });
}

function renderBadges(badgesEl, detalle, activeVariant) {
  if (!badgesEl) return;
  const badges = [];
  const rawLabel = String(detalle.etiqueta || '').trim();
  const lowerLabel = rawLabel.toLocaleLowerCase('es');
  const stock = Number(activeVariant?.stock ?? detalle.stockTotal ?? 0);
  const previous = Number(activeVariant?.precioAnterior);
  const current = Number(activeVariant?.precio);
  const hasDiscount = Number.isFinite(previous) && previous > current && current > 0;

  if (lowerLabel.includes('nuevo')) {
    badges.push({ text: 'Nuevo', tone: 'new' });
  } else if (lowerLabel.includes('oferta') || hasDiscount) {
    badges.push({ text: 'Oferta', tone: 'offer' });
  } else if (rawLabel) {
    badges.push({ text: rawLabel, tone: 'new' });
  }

  if (stock <= 0) {
    badges.push({ text: 'Agotado', tone: 'out' });
  } else if (stock <= 3) {
    badges.push({ text: `¡Últimas ${stock} unidades!`, tone: 'offer' });
  } else {
    badges.push({ text: 'Disponible', tone: 'available' });
  }

  badgesEl.replaceChildren(
    ...badges.map(({ text, tone }) => {
      const span = document.createElement('span');
      span.className = `tcno-product-badge is-${tone}`;
      span.textContent = text;
      return span;
    })
  );
  badgesEl.hidden = badges.length === 0;
}

function renderProductDetail(detalle, initialPrefs) {
  const variantes = Array.isArray(detalle.variantes) ? detalle.variantes : [];
  const opciones = detalle.opcionesDisponibles || {};
  const colorMap = { ...(OPCIONES.colores || {}) };

  const allColors = [];
  const seenColorNames = new Set();
  [...(opciones.colores || []), ...variantes.map((v) => v.color).filter(Boolean)].forEach((c) => {
    if (!c?.nombre) return;
    const key = c.nombre.toLowerCase();
    const hex = c.codigoHex || colorMap[c.nombre] || '#CBD5E1';
    colorMap[c.nombre] = hex;
    if (!seenColorNames.has(key)) {
      seenColorNames.add(key);
      allColors.push({ idColor: c.idColor ?? null, nombre: c.nombre, hex });
    }
  });

  const allStorages = [
    ...new Set(
      (opciones.almacenamientos?.length
        ? opciones.almacenamientos
        : variantes.map((v) => v.almacenamiento)
      )
        .map(Number)
        .filter((n) => Number.isFinite(n) && n > 0)
    )
  ].sort((a, b) => a - b);

  const allRams = [
    ...new Set(
      (opciones.rams?.length ? opciones.rams : variantes.map((v) => v.ram))
        .map(Number)
        .filter((n) => Number.isFinite(n) && n > 0)
    )
  ].sort((a, b) => a - b);

  const isAvail = (v) => v && v.disponible !== false && Number(v.stock || 0) > 0;

  // Resolver variante inicial según parámetros URL (?variante, ?color, ?almacenamiento, ?ram)
  let activeVariant =
    (initialPrefs.varianteId && variantes.find((v) => Number(v.idVariante) === initialPrefs.varianteId)) ||
    variantes.find(
      (v) =>
        isAvail(v) &&
        (!initialPrefs.color || String(v.color?.nombre || '').toLowerCase() === initialPrefs.color.toLowerCase()) &&
        (!initialPrefs.storage || Number(v.almacenamiento) === initialPrefs.storage) &&
        (!initialPrefs.ram || Number(v.ram) === initialPrefs.ram)
    ) ||
    (initialPrefs.color &&
      variantes.find(
        (v) => String(v.color?.nombre || '').toLowerCase() === initialPrefs.color.toLowerCase()
      )) ||
    variantes.find(isAvail) ||
    variantes[0] ||
    null;

  const defaultImageUrl = resolveImageUrl(detalle.imagenPrincipal);
  const baseCopy = buildCopy(detalle, activeVariant);

  document.title = `tcnocenter | ${baseCopy.name}`;

  const brandLink = document.querySelector('[data-breadcrumb-brand]');
  if (brandLink) {
    brandLink.textContent = detalle.marca || detalle.categoria || 'Catálogo';
    brandLink.href = detalle.marca
      ? `catalogo.html?marca=${encodeURIComponent(detalle.marca)}`
      : 'catalogo.html';
  }
  const crumbName = document.querySelector('[data-breadcrumb-name]');
  if (crumbName) crumbName.textContent = baseCopy.name;

  document.querySelector('[data-product-title]').textContent = baseCopy.name;

  const brandEl = document.querySelector('[data-product-brand]');
  if (brandEl) {
    brandEl.textContent = detalle.marca || '';
    brandEl.hidden = !detalle.marca;
  }

  const mainImg = document.querySelector('[data-main-image]');
  mainImg.addEventListener('error', () => {
    if (defaultImageUrl && mainImg.src !== defaultImageUrl) {
      mainImg.src = defaultImageUrl;
    } else if (mainImg.src !== FALLBACK_IMAGE) {
      mainImg.src = FALLBACK_IMAGE;
    }
  });

  // Construir galería de miniaturas deduplicada por imagen/color a partir de las variantes reales
  const track = document.querySelector('[data-thumbs-track]');
  const galleryItems = [];
  const seenGalleryKeys = new Set();
  variantes.forEach((v) => {
    const colorName = v.color?.nombre || '';
    const src = resolveImageUrl(v.imagenUrl || detalle.imagenPrincipal);
    const dedupeKey = `${colorName.toLowerCase()}|${src}`;
    if (!seenGalleryKeys.has(dedupeKey)) {
      seenGalleryKeys.add(dedupeKey);
      galleryItems.push({
        src,
        colorName,
        label: colorName ? `${baseCopy.name} color ${colorName}` : `Vista de ${baseCopy.name}`
      });
    }
  });
  if (galleryItems.length === 0) {
    galleryItems.push({ src: defaultImageUrl, colorName: '', label: `Vista de ${baseCopy.name}` });
  }

  const storagesWrap = document.querySelector('[data-product-storages]');
  const storageOptionsBox = document.querySelector('[data-storage-options]');
  const selectedStorageLabel = document.querySelector('[data-selected-storage]');

  const ramsWrap = document.querySelector('[data-product-rams]');
  const ramOptionsBox = document.querySelector('[data-ram-options]');
  const selectedRamLabel = document.querySelector('[data-selected-ram]');

  const colorsWrap = document.querySelector('[data-product-colors]');
  const dotsBox = document.querySelector('[data-color-dots]');
  const selectedColorLabel = document.querySelector('[data-selected-color]');

  const addCartBtn = document.querySelector('[data-add-cart]');
  const priceEl = document.querySelector('[data-product-price]');
  const oldPriceEl = document.querySelector('[data-product-old-price]');
  const discountEl = document.querySelector('[data-product-discount]');
  const metaEl = document.querySelector('[data-product-meta]');
  const badgesEl = document.querySelector('[data-product-badges]');
  const specsList = document.querySelector('[data-specs-list]');

  const cartProduct = {
    id: detalle.id,
    varianteId: activeVariant?.idVariante ?? null,
    sku: activeVariant?.skuVariante || detalle.sku || '',
    name: baseCopy.name,
    brand: detalle.marca || '',
    price: Number(activeVariant?.precio ?? 0),
    storage: activeVariant?.almacenamiento ?? 0,
    ram: activeVariant?.ram ?? 0,
    display: detalle.pantalla || '',
    camera: detalle.camaraPrincipal,
    stock: Number(activeVariant?.stock ?? detalle.stockTotal ?? 0),
    image: resolveImageUrl(activeVariant?.imagenUrl || detalle.imagenPrincipal),
    selectedColor: activeVariant?.color?.nombre || ''
  };

  let thumbButtons = [];

  function chooseBestVariant(criteria = {}) {
    if (!variantes.length) return null;
    const targetStorage = criteria.storage ?? activeVariant?.almacenamiento;
    const targetRam = criteria.ram ?? activeVariant?.ram;
    const targetColor = criteria.color ?? activeVariant?.color?.nombre;

    const matchColor = (v, c) =>
      !c || String(v.color?.nombre || '').toLowerCase() === String(c).toLowerCase();

    // 1. Coincidencia exacta (almacenamiento + RAM + color)
    const exactAvail = variantes.find(
      (v) =>
        isAvail(v) &&
        (!targetStorage || Number(v.almacenamiento) === Number(targetStorage)) &&
        (!targetRam || Number(v.ram) === Number(targetRam)) &&
        matchColor(v, targetColor)
    );
    if (exactAvail) return exactAvail;

    const exactAny = variantes.find(
      (v) =>
        (!targetStorage || Number(v.almacenamiento) === Number(targetStorage)) &&
        (!targetRam || Number(v.ram) === Number(targetRam)) &&
        matchColor(v, targetColor)
    );
    if (exactAny) return exactAny;

    // 2. Priorizar el atributo recién cambiado por el usuario
    if (criteria.storage != null) {
      return (
        variantes.find(
          (v) => isAvail(v) && Number(v.almacenamiento) === Number(criteria.storage) && matchColor(v, targetColor)
        ) ||
        variantes.find((v) => isAvail(v) && Number(v.almacenamiento) === Number(criteria.storage)) ||
        variantes.find((v) => Number(v.almacenamiento) === Number(criteria.storage)) ||
        activeVariant
      );
    }

    if (criteria.ram != null) {
      return (
        variantes.find(
          (v) =>
            isAvail(v) &&
            Number(v.ram) === Number(criteria.ram) &&
            Number(v.almacenamiento) === Number(targetStorage)
        ) ||
        variantes.find((v) => isAvail(v) && Number(v.ram) === Number(criteria.ram)) ||
        variantes.find((v) => Number(v.ram) === Number(criteria.ram)) ||
        activeVariant
      );
    }

    if (criteria.color != null) {
      return (
        variantes.find(
          (v) =>
            isAvail(v) &&
            matchColor(v, criteria.color) &&
            Number(v.almacenamiento) === Number(targetStorage)
        ) ||
        variantes.find((v) => isAvail(v) && matchColor(v, criteria.color)) ||
        variantes.find((v) => matchColor(v, criteria.color)) ||
        activeVariant
      );
    }

    return activeVariant || variantes[0];
  }

  function syncVariantUI(customImageSrc = null) {
    const copy = buildCopy(detalle, activeVariant);
    const currentStorage = activeVariant?.almacenamiento ?? allStorages[0] ?? 0;
    const currentRam = activeVariant?.ram ?? allRams[0] ?? 0;
    const currentColor = activeVariant?.color?.nombre ?? '';
    const activeImg = customImageSrc || resolveImageUrl(activeVariant?.imagenUrl || detalle.imagenPrincipal);
    const currentPrice = Number(activeVariant?.precio ?? 0);
    const previousPrice = activeVariant?.precioAnterior != null ? Number(activeVariant.precioAnterior) : null;
    const hasDiscount = Number.isFinite(previousPrice) && previousPrice > currentPrice && currentPrice > 0;
    const discountPct = hasDiscount
      ? (activeVariant?.descuento
          ? Math.round(Number(activeVariant.descuento))
          : Math.round(100 * (1 - currentPrice / previousPrice)))
      : 0;
    const stock = Number(activeVariant?.stock ?? detalle.stockTotal ?? 0);
    const available = (activeVariant ? activeVariant.disponible !== false : true) && stock > 0;

    // Actualizar modelo para el carrito
    cartProduct.varianteId = activeVariant?.idVariante ?? null;
    cartProduct.sku = activeVariant?.skuVariante || detalle.sku || '';
    cartProduct.price = currentPrice;
    cartProduct.storage = currentStorage;
    cartProduct.ram = currentRam;
    cartProduct.stock = stock;
    cartProduct.image = activeImg;
    cartProduct.selectedColor = currentColor;

    if (addCartBtn) {
      addCartBtn.dataset.productData = JSON.stringify(cartProduct);
      addCartBtn.disabled = !available;
      if (!addCartBtn.classList.contains('is-added')) {
        addCartBtn.textContent = available ? 'Agregar al carrito' : 'Sin stock en esta combinación';
      }
    }

    // Imagen principal y miniaturas
    mainImg.src = activeImg;
    mainImg.alt = currentColor ? `Imagen de ${copy.name} (${currentColor})` : `Imagen de ${copy.name}`;

    thumbButtons.forEach((btn) => {
      const matches = customImageSrc
        ? btn.dataset.src === customImageSrc
        : (currentColor && btn.dataset.color
            ? btn.dataset.color.toLowerCase() === currentColor.toLowerCase()
            : btn.dataset.src === activeImg);
      btn.classList.toggle('is-active', matches);
    });

    // Precio y descuento
    if (priceEl) priceEl.textContent = `${formatCurrency(currentPrice)} COP`;
    if (oldPriceEl) {
      oldPriceEl.hidden = !hasDiscount;
      oldPriceEl.textContent = hasDiscount ? formatCurrency(previousPrice) : '';
    }
    if (discountEl) {
      discountEl.hidden = !hasDiscount || !discountPct;
      discountEl.textContent = hasDiscount && discountPct ? `-${discountPct}%` : '';
    }

    // Subtítulo meta (Almacenamiento | RAM | Color)
    if (metaEl) {
      const parts = [];
      if (currentStorage) parts.push(formatStorage(currentStorage));
      if (currentRam) parts.push(`${currentRam} GB RAM`);
      if (currentColor) parts.push(currentColor);
      metaEl.textContent = parts.join(' | ');
      metaEl.hidden = parts.length === 0;
    }

    // Insignias y textos descriptivos
    renderBadges(badgesEl, detalle, activeVariant);
    document.querySelector('[data-product-desc]').textContent = copy.desc;
    document.querySelector('[data-tab-details]').textContent = copy.details;
    document.querySelector('[data-tab-packaging]').textContent = copy.packaging;
    document.querySelector('[data-tab-shipping]').textContent = copy.shipping;

    // Tabla de especificaciones técnicas
    if (specsList) {
      const specs = buildSpecsMap(detalle, activeVariant, allColors);
      specsList.replaceChildren(
        ...Object.entries(specs).map(([key, value]) => {
          const dt = document.createElement('dt');
          dt.textContent = key;
          const dd = document.createElement('dd');
          dd.textContent = String(value);
          const wrap = document.createElement('div');
          wrap.className = 'tcno-spec-row';
          wrap.append(dt, dd);
          return wrap;
        })
      );
    }

    // Selector de Almacenamiento
    if (storagesWrap && storageOptionsBox) {
      if (allStorages.length === 0) {
        storagesWrap.hidden = true;
      } else {
        storagesWrap.hidden = false;
        if (selectedStorageLabel) selectedStorageLabel.textContent = formatStorage(currentStorage);
        storageOptionsBox.replaceChildren(
          ...allStorages.map((st) => {
            const isActive = Number(st) === Number(currentStorage);
            const hasStockInStorage = variantes.some(
              (v) => Number(v.almacenamiento) === Number(st) && isAvail(v)
            );
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `tcno-variant-pill${isActive ? ' is-active' : ''}${!hasStockInStorage ? ' is-unavailable' : ''}`;
            btn.textContent = formatStorage(st);
            btn.setAttribute('aria-pressed', String(isActive));
            if (!hasStockInStorage) btn.title = `${formatStorage(st)} (Agotado)`;
            btn.addEventListener('click', () => {
              activeVariant = chooseBestVariant({ storage: st });
              syncVariantUI();
            });
            return btn;
          })
        );
      }
    }

    // Selector de Memoria RAM
    if (ramsWrap && ramOptionsBox) {
      if (allRams.length === 0) {
        ramsWrap.hidden = true;
      } else {
        ramsWrap.hidden = false;
        if (selectedRamLabel) selectedRamLabel.textContent = `${currentRam} GB`;
        ramOptionsBox.replaceChildren(
          ...allRams.map((ramVal) => {
            const isActive = Number(ramVal) === Number(currentRam);
            const existsForStorage = variantes.some(
              (v) =>
                Number(v.ram) === Number(ramVal) &&
                (!currentStorage || Number(v.almacenamiento) === Number(currentStorage))
            );
            const hasStockForCombo = variantes.some(
              (v) =>
                Number(v.ram) === Number(ramVal) &&
                (!currentStorage || Number(v.almacenamiento) === Number(currentStorage)) &&
                isAvail(v)
            );
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `tcno-variant-pill${isActive ? ' is-active' : ''}${!hasStockForCombo ? ' is-unavailable' : ''}`;
            btn.textContent = `${ramVal} GB`;
            btn.setAttribute('aria-pressed', String(isActive));
            if (!existsForStorage) {
              btn.title = `${ramVal} GB (disponible en otra capacidad)`;
            } else if (!hasStockForCombo) {
              btn.title = `${ramVal} GB (agotado en ${formatStorage(currentStorage)})`;
            }
            btn.addEventListener('click', () => {
              activeVariant = chooseBestVariant({ ram: ramVal });
              syncVariantUI();
            });
            return btn;
          })
        );
      }
    }

    // Selector de Colores
    if (colorsWrap && dotsBox) {
      if (!allColors.length) {
        colorsWrap.hidden = true;
        dotsBox.replaceChildren();
      } else {
        colorsWrap.hidden = false;
        if (selectedColorLabel) {
          selectedColorLabel.textContent = available ? currentColor : `${currentColor} (Agotado)`;
        }
        dotsBox.replaceChildren(
          ...allColors.map(({ nombre, hex }) => {
            const isCurrent = nombre.toLowerCase() === currentColor.toLowerCase();
            const hasStockInCurrentCapacity = variantes.some(
              (v) =>
                String(v.color?.nombre || '').toLowerCase() === nombre.toLowerCase() &&
                (!currentStorage || Number(v.almacenamiento) === Number(currentStorage)) &&
                (!currentRam || Number(v.ram) === Number(currentRam)) &&
                isAvail(v)
            );
            const dot = document.createElement('span');
            dot.className = `tcno-color-dot${isCurrent ? ' is-active' : ''}${!hasStockInCurrentCapacity ? ' is-unavailable' : ''}`;
            dot.dataset.color = nombre;
            dot.setAttribute('role', 'button');
            dot.setAttribute('tabindex', '0');
            dot.setAttribute('aria-pressed', String(isCurrent));
            dot.title = hasStockInCurrentCapacity ? nombre : `${nombre} (sin stock en esta capacidad)`;
            dot.setAttribute('aria-label', `${copy.name} color ${nombre}`);
            dot.style.setProperty('--dot', hex);
            dot.style.backgroundColor = hex;

            const onSelect = () => {
              activeVariant = chooseBestVariant({ color: nombre });
              syncVariantUI();
            };
            dot.addEventListener('click', onSelect);
            dot.addEventListener('keydown', (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelect();
              }
            });
            return dot;
          })
        );
      }
    }
  }

  // Renderizar miniaturas
  thumbButtons = galleryItems.map(({ src, label, colorName }, index) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tcno-thumb${index === 0 ? ' is-active' : ''}`;
    btn.setAttribute('aria-label', label);
    btn.dataset.index = String(index);
    btn.dataset.src = src;
    if (colorName) btn.dataset.color = colorName;

    const img = document.createElement('img');
    img.src = src;
    img.alt = '';
    img.loading = 'lazy';
    img.addEventListener(
      'error',
      () => {
        if (defaultImageUrl && img.src !== defaultImageUrl) {
          img.src = defaultImageUrl;
        } else if (img.src !== FALLBACK_IMAGE) {
          img.src = FALLBACK_IMAGE;
        }
      },
      { once: true }
    );
    btn.append(img);
    btn.addEventListener('click', () => {
      if (colorName) {
        activeVariant = chooseBestVariant({ color: colorName });
        syncVariantUI();
      } else {
        syncVariantUI(src);
      }
    });
    return btn;
  });
  track.replaceChildren(...thumbButtons);

  syncVariantUI();

  document.querySelector('[data-product-status]').hidden = true;
  document.querySelector('[data-product-shell]').hidden = false;

  return cartProduct;
}

async function initReviewsSection(productId) {
  const topStars = document.querySelector('[data-stars]');
  const topReviewsText = document.querySelector('[data-reviews]');
  const tabCountEl = document.querySelector('[data-tab-reviews-count]');
  const summaryAvgEl = document.querySelector('[data-reviews-avg]');
  const summaryStarsEl = document.querySelector('[data-reviews-summary-stars]');
  const summaryCountEl = document.querySelector('[data-reviews-summary-count]');
  const emptyEl = document.querySelector('[data-reviews-empty]');
  const listEl = document.querySelector('[data-reviews-list]');
  const guestBox = document.querySelector('[data-review-guest-box]');
  const loginBtn = document.querySelector('[data-review-login-btn]');
  const form = document.querySelector('[data-review-form]');
  const starPicker = document.querySelector('[data-star-picker]');
  const starLabel = document.querySelector('[data-star-label]');
  const alertEl = document.querySelector('[data-review-alert]');
  const submitBtn = document.querySelector('[data-review-submit]');

  let selectedScore = 5;

  if (topReviewsText) {
    topReviewsText.style.cursor = 'pointer';
    topReviewsText.title = 'Ver reseñas del producto';
    topReviewsText.addEventListener('click', () => {
      activateTab('reviews');
      document.querySelector('[data-tab="reviews"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  function showReviewAlert(type, message) {
    if (!alertEl) return;
    if (!message) {
      alertEl.hidden = true;
      alertEl.textContent = '';
      alertEl.className = 'tcno-review-alert';
      return;
    }
    alertEl.hidden = false;
    alertEl.textContent = message;
    alertEl.className = `tcno-review-alert ${type === 'success' ? 'is-success' : 'is-error'}`;
  }

  function syncReviewAuthState() {
    const loggedIn = TcnoAuth.isAuthenticated();
    if (guestBox) guestBox.hidden = loggedIn;
    if (form) form.hidden = !loggedIn;
  }

  syncReviewAuthState();
  window.addEventListener('tcno:auth-changed', syncReviewAuthState);

  loginBtn?.addEventListener('click', () => {
    const navLoginTrigger = document.querySelector('[data-account-login]');
    if (navLoginTrigger) {
      navLoginTrigger.click();
      return;
    }
    try {
      sessionStorage.setItem('tcno_auth_redirect', window.location.pathname + window.location.search);
    } catch {
      // Continuar con redirección
    }
    window.location.href = './index.html?auth=login';
  });

  if (starPicker) {
    const starBtns = Array.from(starPicker.querySelectorAll('[data-star-value]'));
    const paintStars = (score) => {
      starBtns.forEach((btn) => {
        const val = Number(btn.dataset.starValue);
        btn.classList.toggle('is-selected', val <= score);
        btn.setAttribute('aria-pressed', String(val === score));
      });
      if (starLabel) starLabel.textContent = `${score} de 5`;
    };
    paintStars(selectedScore);

    starBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedScore = Number(btn.dataset.starValue) || 5;
        paintStars(selectedScore);
      });
    });
  }

  async function refreshReviews({ force = false } = {}) {
    try {
      const { content, totalElements, promedio } = await listarResenasProducto(productId, {
        size: 50,
        force
      });

      if (topStars) topStars.innerHTML = renderStars(promedio);
      if (topReviewsText) {
        topReviewsText.textContent =
          totalElements > 0
            ? `${promedio.toFixed(1)} · ${totalElements} ${totalElements === 1 ? 'reseña' : 'reseñas'}`
            : 'Sin reseñas aún · Sé el primero en opinar';
      }
      if (tabCountEl) {
        tabCountEl.textContent = totalElements > 0 ? `(${totalElements})` : '';
      }
      if (summaryAvgEl) {
        summaryAvgEl.textContent = totalElements > 0 ? promedio.toFixed(1) : '—';
      }
      if (summaryStarsEl) {
        summaryStarsEl.innerHTML = renderStars(promedio);
      }
      if (summaryCountEl) {
        summaryCountEl.textContent =
          totalElements > 0
            ? `${totalElements} ${totalElements === 1 ? 'reseña publicada' : 'reseñas publicadas'}`
            : 'Sin calificaciones publicadas todavía';
      }

      if (!listEl || !emptyEl) return;

      emptyEl.hidden = content.length > 0;
      listEl.replaceChildren(
        ...content.map((rev) => {
          const card = document.createElement('article');
          card.className = 'tcno-review-item';

          const head = document.createElement('div');
          head.className = 'tcno-review-item__head';

          const author = document.createElement('strong');
          author.textContent = rev.autor || 'Cliente tcnocenter';

          const dateSpan = document.createElement('small');
          dateSpan.textContent = formatDate(rev.creadoEn);

          head.append(author, dateSpan);

          const starsRow = document.createElement('div');
          starsRow.className = 'tcno-stars tcno-review-item__stars';
          starsRow.setAttribute('aria-label', `${rev.puntuacion} de 5 estrellas`);
          starsRow.innerHTML = renderStars(rev.puntuacion);

          card.append(head, starsRow);

          if (rev.comentario && String(rev.comentario).trim()) {
            const comment = document.createElement('p');
            comment.className = 'tcno-review-item__comment';
            comment.textContent = String(rev.comentario).trim();
            card.append(comment);
          }

          return card;
        })
      );
    } catch (error) {
      console.warn('[producto] No se pudieron cargar las reseñas:', error);
      if (topStars) topStars.innerHTML = renderStars(0);
      if (topReviewsText) topReviewsText.textContent = 'Reseñas no disponibles';
    }
  }

  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!TcnoAuth.isAuthenticated()) {
      syncReviewAuthState();
      return;
    }

    const commentEl = form.elements.namedItem('comentario');
    const comentario = String(commentEl?.value || '').trim();

    showReviewAlert(null, '');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Enviando…';
    }

    try {
      const created = await crearResenaProducto(productId, {
        puntuacion: selectedScore,
        comentario
      });
      form.reset();
      selectedScore = 5;
      starPicker?.querySelectorAll('[data-star-value]').forEach((b) => b.classList.add('is-selected'));
      if (starLabel) starLabel.textContent = '5 de 5';

      const estado = String(created?.estado || 'pendiente').toLowerCase();
      if (estado === 'publicada') {
        showReviewAlert('success', '¡Gracias! Tu reseña ha sido publicada.');
        await refreshReviews({ force: true });
      } else {
        showReviewAlert(
          'success',
          '¡Gracias por tu calificación! Tu reseña fue enviada y se publicará una vez sea aprobada por moderación.'
        );
      }
    } catch (error) {
      showReviewAlert('error', error.message || 'No pudimos registrar tu reseña. Intenta de nuevo.');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Enviar reseña';
      }
    }
  });

  await refreshReviews();
}

function bindInteractions(cartProduct) {
  const cartBtn = document.querySelector('[data-add-cart]');
  const wishlist = document.querySelector('[data-wishlist]');
  const mainImg = document.querySelector('[data-main-image]');
  const zoomBtn = document.querySelector('[data-image-zoom]');
  const lightbox = document.querySelector('[data-image-lightbox]');
  const lightboxImg = document.querySelector('[data-lightbox-image]');

  const flashCartButton = () => {
    if (!cartBtn) return;
    cartBtn.classList.add('is-added');
    cartBtn.textContent = 'Agregado ✓';
    window.setTimeout(() => {
      cartBtn.classList.remove('is-added');
      cartBtn.textContent =
        Number(cartProduct.stock) > 0 ? 'Agregar al carrito' : 'Sin stock en esta combinación';
    }, 1800);
  };

  cartBtn?.addEventListener('click', (event) => {
    event?.preventDefault();
    event?.stopPropagation();
    if (cartBtn.disabled || Number(cartProduct.stock) <= 0) return;
    const added = window.TcnoCart?.add({ ...cartProduct }, 1) !== false;
    if (added) flashCartButton();
  });

  if (wishlist && window.TcnoFavorites) {
    const favorites = window.TcnoFavorites;
    const updateWishlistButton = (isFavorite) => {
      wishlist.setAttribute('aria-pressed', String(isFavorite));
      wishlist.classList.toggle('is-active', isFavorite);
      wishlist.setAttribute(
        'aria-label',
        `${isFavorite ? 'Quitar' : 'Agregar'} ${cartProduct.name} ${isFavorite ? 'de' : 'a'} favoritos`
      );
    };

    updateWishlistButton(favorites.has(cartProduct.id));
    wishlist.addEventListener('click', () => {
      updateWishlistButton(favorites.toggle(cartProduct.id));
    });
    window.addEventListener('tcno:favorites-changed', (event) => {
      const ids = event.detail?.ids;
      const isFavorite = Array.isArray(ids)
        ? ids.some((id) => String(id) === String(cartProduct.id))
        : favorites.has(cartProduct.id);
      updateWishlistButton(isFavorite);
    });
    window.addEventListener('storage', (event) => {
      if (event.key === favorites.storageKey) {
        updateWishlistButton(favorites.has(cartProduct.id));
      }
    });
  }

  document.querySelectorAll('[data-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      activateTab(tab.dataset.tab);
    });
  });

  const track = document.querySelector('[data-thumbs-track]');
  document.querySelector('[data-thumb-prev]')?.addEventListener('click', () => {
    track?.scrollBy({ top: -88, behavior: 'smooth' });
  });
  document.querySelector('[data-thumb-next]')?.addEventListener('click', () => {
    track?.scrollBy({ top: 88, behavior: 'smooth' });
  });

  const openLightbox = () => {
    if (!lightbox || !lightboxImg || !mainImg?.src) return;
    lightboxImg.src = mainImg.src;
    lightboxImg.alt = mainImg.alt || 'Imagen ampliada del producto';
    lightbox.hidden = false;
    document.body.classList.add('tcno-lightbox-open');
    lightbox.querySelector('[data-lightbox-close]')?.focus();
  };

  const closeLightbox = () => {
    if (!lightbox) return;
    lightbox.hidden = true;
    document.body.classList.remove('tcno-lightbox-open');
    if (lightboxImg) lightboxImg.removeAttribute('src');
    zoomBtn?.focus();
  };

  zoomBtn?.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    openLightbox();
  });

  mainImg?.addEventListener('click', openLightbox);

  lightbox?.querySelectorAll('[data-lightbox-close]').forEach((el) => {
    el.addEventListener('click', closeLightbox);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && lightbox && !lightbox.hidden) {
      closeLightbox();
    }
  });
}

async function initProductPage({ force = false } = {}) {
  const prefs = getQueryParams();
  if (!prefs.id) {
    showStatus('No se indicó un producto. Elige uno desde el catálogo.');
    return;
  }

  showStatus('Consultando información del producto…', { showBack: false });

  try {
    const [, detalle] = await Promise.all([
      cargarMaestros({ force }).catch(() => OPCIONES),
      obtenerDetalleProducto(prefs.id, { force })
    ]);

    const cartProduct = renderProductDetail(detalle, prefs);
    bindInteractions(cartProduct);
    await initReviewsSection(detalle.id);
  } catch (error) {
    console.error('[producto] Error al cargar detalle desde la API:', error);
    if (error?.status === 404) {
      showStatus('No encontramos ese producto en el catálogo actual.');
    } else {
      showStatus(
        error?.message || 'No se pudo conectar con el servidor para cargar este producto.',
        {
          showBack: true,
          onRetry: () => {
            void initProductPage({ force: true });
          }
        }
      );
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void initProductPage());
} else {
  void initProductPage();
}
