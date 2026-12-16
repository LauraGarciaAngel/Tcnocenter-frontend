// ============================================================================
// productos.js — Cliente API para Catálogo, Maestros, Detalle y Reseñas
// Conecta la tienda con PostgreSQL / Spring Boot (/api/v1/*)
// ============================================================================

import TcnoAuth from '../auth.js';

const LEGACY_PRODUCTS_KEY = 'tcno_productos';
const CATALOG_PRODUCTS_CHANGED_KEY = 'tcno_catalog_products_changed';

export const OPCIONES = {
  marcas: [],
  marcasDetalle: [],
  categorias: [],
  categoriasDetalle: [],
  almacenamientos: [64, 128, 256, 512, 1024],
  etiquetas: [],
  etiquetasDetalle: [],
  colores: {
    Negro: '#000000',
    Grafito: '#383838',
    Gris: '#808080',
    Plata: '#C0C0C0',
    Blanco: '#FFFFFF',
    Celeste: '#87CEEB',
    Azul: '#2196F3',
    Verde: '#4CAF50',
    Morado: '#800080',
    Rosado: '#FFC0CB',
    Dorado: '#D4AF37',
    Rojo: '#F44336'
  },
  coloresDetalle: []
};

let maestrosPromise = null;
let productosPromise = null;
const detallesCache = new Map();
const resenasCache = new Map();

/**
 * Ejecuta una petición JSON contra el backend desplegado de tcnocenter.
 * @param {string} path
 * @param {{ method?: string, body?: unknown, auth?: boolean }} [options]
 */
async function requestApi(path, { method = 'GET', body, auth = false } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (auth) {
    const token = TcnoAuth.getToken();
    if (!token) {
      const err = new Error('Debes iniciar sesión para realizar esta acción.');
      err.status = 401;
      err.code = 'SESION_REQUERIDA';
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
    const netError = new Error(
      'No pudimos conectar con el servidor de tcnocenter. Verifica tu conexión o intenta nuevamente en unos segundos.'
    );
    netError.status = 0;
    netError.code = 'RED_NO_DISPONIBLE';
    throw netError;
  }

  if (response.status === 204) return null;

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = TcnoAuth.parseApiError(payload, response.status);
    if (auth && response.status === 401) {
      TcnoAuth.clearSessionStorage();
    }
    const err = new Error(parsed.message);
    err.status = parsed.status;
    err.code = parsed.code;
    err.fieldErrors = parsed.fieldErrors;
    throw err;
  }

  return payload;
}

/**
 * Carga marcas, colores, etiquetas y categorías reales desde `/api/v1/*`
 * y sincroniza `OPCIONES` en memoria.
 */
export async function cargarMaestros({ force = false } = {}) {
  if (maestrosPromise && !force) {
    return maestrosPromise;
  }

  maestrosPromise = (async () => {
    const [marcasRes, coloresRes, etiquetasRes, categoriasRes] = await Promise.all([
      requestApi('/api/v1/marcas').catch(() => []),
      requestApi('/api/v1/colores').catch(() => []),
      requestApi('/api/v1/etiquetas').catch(() => []),
      requestApi('/api/v1/categorias').catch(() => [])
    ]);

    if (Array.isArray(marcasRes) && marcasRes.length > 0) {
      const activas = marcasRes.filter((m) => m?.nombre && m.estado !== false);
      OPCIONES.marcasDetalle = activas;
      OPCIONES.marcas = activas.map((m) => String(m.nombre).trim());
    }

    if (Array.isArray(categoriasRes) && categoriasRes.length > 0) {
      const activas = categoriasRes.filter((c) => c?.nombre && c.estado !== false);
      OPCIONES.categoriasDetalle = activas;
      OPCIONES.categorias = activas.map((c) => String(c.nombre).trim());
    }

    if (Array.isArray(etiquetasRes) && etiquetasRes.length > 0) {
      const activas = etiquetasRes.filter((e) => e?.nombre && e.estado !== false);
      OPCIONES.etiquetasDetalle = activas;
      OPCIONES.etiquetas = activas.map((e) => String(e.nombre).trim());
    }

    if (Array.isArray(coloresRes) && coloresRes.length > 0) {
      const validos = coloresRes.filter((c) => c?.nombre);
      OPCIONES.coloresDetalle = validos;
      validos.forEach((c) => {
        const nombre = String(c.nombre).trim();
        if (nombre && c.codigoHex) {
          OPCIONES.colores[nombre] = String(c.codigoHex).trim();
        }
      });
    }

    return OPCIONES;
  })();

  try {
    return await maestrosPromise;
  } catch (error) {
    maestrosPromise = null;
    throw error;
  }
}

/**
 * Normaliza un `ProductoResumenResponse` de `GET /api/v1/productos` al contrato
 * consumido por Catálogo, Inicio, Favoritos y vistas compartidas.
 */
function normalizarResumenApi(item) {
  const almacenamientos = Array.isArray(item.almacenamientos)
    ? item.almacenamientos.map(Number).filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b)
    : [];

  const rams = Array.isArray(item.rams)
    ? item.rams.map(Number).filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b)
    : [];

  const coloresDetalle = Array.isArray(item.colores)
    ? item.colores
        .filter((c) => c && c.nombre)
        .map((c) => {
          const nombre = String(c.nombre).trim();
          const codigoHex = String(c.codigoHex || OPCIONES.colores[nombre] || '#CBD5E1').trim();
          if (nombre && codigoHex) {
            OPCIONES.colores[nombre] = codigoHex;
          }
          return {
            idColor: c.idColor ?? null,
            nombre,
            codigoHex
          };
        })
    : [];

  const precio = Number(item.precioDesde ?? item.precio ?? 0);
  const precioAnteriorRaw = item.precioAnterior != null ? Number(item.precioAnterior) : null;
  const precioAnterior = Number.isFinite(precioAnteriorRaw) && precioAnteriorRaw > precio
    ? precioAnteriorRaw
    : null;

  const descuento = item.descuento != null && Number(item.descuento) > 0
    ? Math.round(Number(item.descuento))
    : (precioAnterior && precio > 0 ? Math.round(100 * (1 - precio / precioAnterior)) : 0);

  const stockTotal = Number(item.stockTotal ?? item.stock ?? 0);
  const estadoStock = item.estadoStock || (stockTotal <= 0 ? 'AGOTADO' : stockTotal <= 10 ? 'STOCK_BAJO' : 'EN_STOCK');
  const marca = String(item.marca || '').trim();
  const modelo = String(item.modelo || item.nombre || '').trim();
  const nombre = String(item.nombre || `${marca} ${modelo}`).trim();
  const imagen = String(item.imagenPrincipal || item.imagen || '').trim();
  const ratingReal = item.rating != null ? Number(item.rating) : null;
  const reviewsReales = item.reviews != null ? Number(item.reviews) : null;

  return {
    id: item.id,
    nombre,
    marca,
    modelo,
    sku: item.sku || '',
    categoria: String(item.categoria || 'Celulares').trim(),
    etiqueta: item.etiqueta ? String(item.etiqueta).trim() : '',
    etiquetaColor: item.etiquetaColor || null,
    precio,
    precioDesde: precio,
    precioAnterior,
    descuento,
    almacenamiento: almacenamientos[0] ?? 0,
    almacenamientos,
    ram: rams[0] ?? 0,
    rams,
    pantalla: item.pantalla ? String(item.pantalla).trim() : '',
    camaraPrincipal: item.camaraPrincipal != null ? Number(item.camaraPrincipal) : null,
    stock: stockTotal,
    stockTotal,
    estadoStock,
    activo: true,
    colores: coloresDetalle.map((c) => c.nombre),
    coloresDetalle,
    imagen,
    imagenPrincipal: imagen,
    imagenesPorColor: {},
    rating: ratingReal,
    reviews: reviewsReales
  };
}

/**
 * Obtiene todos los productos activos del catálogo público (`GET /api/v1/productos`),
 * recorriendo páginas adicionales si existieran más de 100 registros.
 */
export async function cargarProductos({ force = false } = {}) {
  if (productosPromise && !force) {
    return productosPromise;
  }

  // Limpiar caché legado en localStorage para evitar desincronización con PostgreSQL.
  try {
    localStorage.removeItem(LEGACY_PRODUCTS_KEY);
  } catch {
    // Ignorar si el navegador restringe localStorage
  }

  productosPromise = (async () => {
    const [, firstPage] = await Promise.all([
      cargarMaestros({ force }).catch(() => OPCIONES),
      requestApi('/api/v1/productos?page=0&size=100&sort=id,asc')
    ]);

    const items = Array.isArray(firstPage?.content) ? [...firstPage.content] : [];
    const totalPages = Number(firstPage?.totalPages || 1);

    if (totalPages > 1) {
      const extraRequests = [];
      for (let page = 1; page < totalPages; page += 1) {
        extraRequests.push(requestApi(`/api/v1/productos?page=${page}&size=100&sort=id,asc`));
      }
      const extraPages = await Promise.all(extraRequests);
      extraPages.forEach((p) => {
        if (Array.isArray(p?.content)) {
          items.push(...p.content);
        }
      });
    }

    const normalizados = items.map(normalizarResumenApi);

    // Actualizar opciones de almacenamiento con cualquier capacidad presente en base de datos
    const todosAlmacenamientos = new Set([
      ...OPCIONES.almacenamientos,
      ...normalizados.flatMap((p) => p.almacenamientos)
    ]);
    OPCIONES.almacenamientos = [...todosAlmacenamientos]
      .filter((n) => Number.isFinite(n) && n > 0)
      .sort((a, b) => a - b);

    return normalizados;
  })();

  try {
    return await productosPromise;
  } catch (error) {
    productosPromise = null;
    throw error;
  }
}

/**
 * Consulta el detalle completo de un producto y todas sus variantes combinadas
 * (`GET /api/v1/productos/{id}`).
 * @param {number|string} idProducto
 * @param {{ force?: boolean }} [options]
 */
export async function obtenerDetalleProducto(idProducto, { force = false } = {}) {
  const key = String(idProducto);
  if (!force && detallesCache.has(key)) {
    return detallesCache.get(key);
  }

  const promise = requestApi(`/api/v1/productos/${encodeURIComponent(key)}`);
  detallesCache.set(key, promise);

  try {
    return await promise;
  } catch (error) {
    detallesCache.delete(key);
    throw error;
  }
}

/**
 * Lista las reseñas publicadas de un producto (`GET /api/v1/productos/{id}/resenas`)
 * y calcula su calificación promedio.
 * @param {number|string} idProducto
 * @param {{ page?: number, size?: number, force?: boolean }} [options]
 */
export async function listarResenasProducto(idProducto, { page = 0, size = 50, force = false } = {}) {
  const cacheKey = `${idProducto}:${page}:${size}`;
  if (!force && resenasCache.has(cacheKey)) {
    return resenasCache.get(cacheKey);
  }

  const promise = (async () => {
    const data = await requestApi(
      `/api/v1/productos/${encodeURIComponent(idProducto)}/resenas?page=${page}&size=${size}&sort=id,desc`
    );
    const content = Array.isArray(data?.content) ? data.content : [];
    const totalElements = Number(data?.totalElements ?? content.length);
    const suma = content.reduce((acc, r) => acc + Number(r?.puntuacion || 0), 0);
    const promedio = content.length > 0 ? Number((suma / content.length).toFixed(1)) : 0;

    return {
      content,
      page: Number(data?.page ?? page),
      size: Number(data?.size ?? size),
      totalElements,
      totalPages: Number(data?.totalPages ?? 1),
      promedio
    };
  })();

  resenasCache.set(cacheKey, promise);

  try {
    return await promise;
  } catch (error) {
    resenasCache.delete(cacheKey);
    throw error;
  }
}

/**
 * Envía una nueva reseña autenticada (`POST /api/v1/productos/{id}/resenas`).
 * Nota: el backend registra las nuevas reseñas en estado `pendiente` para moderación.
 * @param {number|string} idProducto
 * @param {{ puntuacion: number, comentario?: string }} payload
 */
export async function crearResenaProducto(idProducto, { puntuacion, comentario = '' }) {
  const result = await requestApi(`/api/v1/productos/${encodeURIComponent(idProducto)}/resenas`, {
    method: 'POST',
    auth: true,
    body: {
      puntuacion: Number(puntuacion),
      comentario: String(comentario || '').trim() || null
    }
  });
  // Invalidar caché de reseñas de este producto
  for (const key of resenasCache.keys()) {
    if (key.startsWith(`${idProducto}:`)) {
      resenasCache.delete(key);
    }
  }
  return result;
}

/**
 * Lee el catálogo administrativo, incluyendo productos inactivos y todas sus variantes.
 * @param {{ size?: number }} [options]
 * @returns {Promise<Array<object>>}
 */
export async function cargarProductosAdmin({ size = 100 } = {}) {
  const first = await requestApi(`/api/v1/admin/productos?page=0&size=${size}&sort=id,asc`, { auth: true });
  const items = Array.isArray(first?.content) ? [...first.content] : [];
  const totalPages = Number(first?.totalPages || 1);

  for (let page = 1; page < totalPages; page += 1) {
    const response = await requestApi(`/api/v1/admin/productos?page=${page}&size=${size}&sort=id,asc`, { auth: true });
    if (Array.isArray(response?.content)) items.push(...response.content);
  }
  return items;
}

/** Obtiene el DTO completo para editar un producto. */
export function obtenerProductoAdmin(id) {
  return requestApi(`/api/v1/admin/productos/${encodeURIComponent(id)}`, { auth: true });
}

/** Crea o actualiza el producto y sus variantes. */
export async function guardarProductoAdmin(id, payload) {
  const result = await requestApi(id == null
    ? '/api/v1/admin/productos'
    : `/api/v1/admin/productos/${encodeURIComponent(id)}`, {
    method: id == null ? 'POST' : 'PUT',
    auth: true,
    body: payload
  });
  reiniciarProductos();
  return result;
}

/** Cambia el estado de publicación del producto. */
export async function cambiarEstadoProductoAdmin(id, estado) {
  const result = await requestApi(`/api/v1/admin/productos/${encodeURIComponent(id)}/estado`, {
    method: 'PATCH',
    auth: true,
    body: { estado: Boolean(estado) }
  });
  reiniciarProductos();
  return result;
}

/** Elimina el producto; el servidor puede desactivarlo cuando exista historial. */
export async function eliminarProductoAdmin(id) {
  const result = await requestApi(`/api/v1/admin/productos/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    auth: true
  });
  reiniciarProductos();
  return result;
}

export function reiniciarProductos() {
  productosPromise = null;
  maestrosPromise = null;
  detallesCache.clear();
  resenasCache.clear();
  try {
    localStorage.removeItem(LEGACY_PRODUCTS_KEY);
    localStorage.setItem(CATALOG_PRODUCTS_CHANGED_KEY, `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  } catch {
    // Ignorar si localStorage no está disponible
  }
}
