// ============================================================================
// auth.js — Autenticación, gestión de perfil y cierre de sesión (tcnocenter)
// ============================================================================

const DEFAULT_API_BASE_URL = 'https://tcnocenter-backend.onrender.com';

export const AUTH_TOKEN_KEY = 'tcno_auth_token';
export const CURRENT_USER_KEY = 'tcnoCurrentUser';
export const LEGACY_USERS_KEY = 'tcnoUsers';
export const CART_STORAGE_KEY = 'tcno_cart';
export const HOME_CART_STORAGE_KEY = 'tcnocenter:inicio:cart';
export const GUEST_CART_TOKEN_KEY = 'tcno_cart_token';
export const AUTH_REDIRECT_KEY = 'tcno_auth_redirect';
export const LOGOUT_NOTICE_KEY = 'tcno_logout_notice';

/**
 * Normaliza una URL base del backend eliminando barras finales y el sufijo `/api/v1`
 * para evitar duplicarlo en las peticiones que ya concatenan `/api/v1/...`.
 * @param {string} rawUrl
 * @returns {string}
 */
function normalizeApiBaseUrl(rawUrl) {
  return String(rawUrl || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/api\/v1$/i, '');
}

/**
 * Resuelve la URL base del backend Spring Boot.
 * Permite sobreescritura por meta tag `<meta name="tcno-api-base" content="...">` o `window.TCNO_API_BASE_URL`.
 * @returns {string}
 */
export function getApiBaseUrl() {
  if (typeof window !== 'undefined' && typeof window.TCNO_API_BASE_URL === 'string' && window.TCNO_API_BASE_URL.trim()) {
    return normalizeApiBaseUrl(window.TCNO_API_BASE_URL);
  }
  const metaTag = typeof document !== 'undefined'
    ? document.querySelector('meta[name="tcno-api-base"]')
    : null;
  const metaContent = metaTag?.getAttribute('content')?.trim();
  if (metaContent) {
    return normalizeApiBaseUrl(metaContent);
  }
  return normalizeApiBaseUrl(DEFAULT_API_BASE_URL);
}

/**
 * Normaliza el correo electrónico en minúsculas y sin espacios extremos,
 * en congruencia con el constraint `usuarios_correo_minusculas` de PostgreSQL.
 * @param {string} email
 * @returns {string}
 */
export function normalizeEmail(email) {
  return String(email ?? '').trim().toLowerCase();
}

/**
 * Genera un UUID v4 compatible con el campo `carritos.token_invitado` (UUID).
 * @returns {string}
 */
function createGuestCartUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const rand = Math.floor(Math.random() * 16);
    const value = char === 'x' ? rand : (rand & 0x3) | 0x8;
    return value.toString(16);
  });
}

/**
 * Garantiza que nunca se almacene ni propague `contrasenaHash` o `contrasena` en el cliente.
 * @param {Record<string, unknown> | null | undefined} rawUser
 * @returns {{id: number|null, nombreCompleto: string, correoElectronico: string, telefono: string, rol: string, estado: boolean, creadoEn: string|null} | null}
 */
export function sanitizeUser(rawUser) {
  if (!rawUser || typeof rawUser !== 'object') return null;

  const correoElectronico = normalizeEmail(rawUser.correoElectronico ?? rawUser.email);
  const nombreCompleto = String(rawUser.nombreCompleto ?? rawUser.name ?? '').trim();
  if (!correoElectronico || !nombreCompleto) return null;

  return {
    id: rawUser.id ?? null,
    nombreCompleto,
    correoElectronico,
    telefono: rawUser.telefono ? String(rawUser.telefono).trim() : '',
    rol: String(rawUser.rol ?? rawUser.role ?? 'cliente').trim().toLowerCase() || 'cliente',
    estado: rawUser.estado !== false,
    creadoEn: rawUser.creadoEn ?? rawUser.createdAt ?? null
  };
}

/**
 * Lee el token JWT guardado en `localStorage`.
 * @returns {string}
 */
export function getToken() {
  try {
    return String(localStorage.getItem(AUTH_TOKEN_KEY) || '').trim();
  } catch {
    return '';
  }
}

/**
 * Lee los datos públicos del usuario autenticado desde `localStorage`.
 * @returns {ReturnType<typeof sanitizeUser>}
 */
export function getCurrentUser() {
  try {
    const raw = localStorage.getItem(CURRENT_USER_KEY);
    if (!raw) return null;
    return sanitizeUser(JSON.parse(raw));
  } catch {
    return null;
  }
}

/**
 * Comprueba si existe una sesión autenticada válida (token + usuario).
 * @returns {boolean}
 */
export function isAuthenticated() {
  return Boolean(getToken() && getCurrentUser());
}

/**
 * Obtiene iniciales legibles para el avatar en navbar y vista de perfil.
 * @param {string} name
 * @returns {string}
 */
export function getUserInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'TC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/**
 * Formatea la fecha `creadoEn` de PostgreSQL en español de Colombia.
 * @param {string | null | undefined} isoDate
 * @returns {string}
 */
export function formatRegistrationDate(isoDate) {
  if (!isoDate) return 'No disponible';
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return 'No disponible';
  return new Intl.DateTimeFormat('es-CO', {
    day: '2-digit',
    month: 'long',
    year: 'numeric'
  }).format(parsed);
}

/**
 * Persiste el token JWT y la representación segura del usuario en `localStorage`.
 * @param {{ token?: string, usuario?: Record<string, unknown> }} sessionPayload
 * @returns {ReturnType<typeof sanitizeUser>}
 */
export function saveSession({ token, usuario }) {
  const safeUser = sanitizeUser(usuario);
  if (token) {
    localStorage.setItem(AUTH_TOKEN_KEY, String(token).trim());
  }
  if (safeUser) {
    localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(safeUser));
  }
  // Elimina cualquier rastro legado con contraseñas en texto plano.
  localStorage.removeItem(LEGACY_USERS_KEY);
  return safeUser;
}

/**
 * Emite un evento global para sincronizar navbar, perfil y carrito tras cambios de sesión.
 * @param {{ user?: ReturnType<typeof sanitizeUser>, reason?: string }} detail
 */
function dispatchAuthChanged(detail = {}) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('tcno:auth-changed', {
    detail: {
      user: 'user' in detail ? detail.user : getCurrentUser(),
      reason: detail.reason || 'update'
    }
  }));
}

/**
 * Interpreta las respuestas `ApiError` del backend Spring Boot.
 * @param {unknown} payload
 * @param {number} status
 * @returns {{ message: string, code: string, status: number, fieldErrors: Record<string, string> }}
 */
export function parseApiError(payload, status = 500) {
  const fieldErrors = {};
  if (payload && typeof payload === 'object' && Array.isArray(payload.details)) {
    payload.details.forEach((detail) => {
      if (detail?.field && detail?.message && !fieldErrors[detail.field]) {
        fieldErrors[detail.field] = String(detail.message);
      }
    });
  }

  const fallbackByStatus = {
    400: 'Revisa los datos ingresados e intenta de nuevo.',
    401: 'Tu sesión expiró o las credenciales son inválidas.',
    403: 'No tienes permisos para realizar esta acción.',
    404: 'No encontramos la información solicitada.',
    409: 'El correo electrónico ya se encuentra registrado.',
    422: 'Los datos no cumplen las validaciones requeridas.'
  };

  const message = (payload && typeof payload === 'object' && typeof payload.message === 'string' && payload.message.trim())
    ? payload.message.trim()
    : (fallbackByStatus[status] || 'Ocurrió un error inesperado. Intenta de nuevo más tarde.');

  const code = (payload && typeof payload === 'object' && typeof payload.code === 'string')
    ? payload.code
    : 'ERROR_API';

  return { message, code, status, fieldErrors };
}

/**
 * Valida en cliente los campos editables de `usuarios` antes de enviar `PUT /api/v1/usuarios/perfil`.
 * @param {{ nombreCompleto: string, correoElectronico: string, telefono?: string }} data
 * @returns {Record<string, string>}
 */
export function validateProfilePayload(data) {
  const errors = {};
  const nombre = String(data?.nombreCompleto || '').trim();
  const correo = normalizeEmail(data?.correoElectronico);
  const telefono = String(data?.telefono || '').trim();

  if (nombre.length < 3 || nombre.length > 255) {
    errors.nombreCompleto = 'El nombre completo debe tener entre 3 y 255 caracteres.';
  }

  if (!correo || correo.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) {
    errors.correoElectronico = 'Ingresa un correo electrónico válido (máximo 255 caracteres).';
  }

  if (telefono) {
    if (telefono.length > 25) {
      errors.telefono = 'El teléfono no puede superar los 25 caracteres.';
    } else if (!/^[+0-9()\s-]{7,25}$/.test(telefono)) {
      errors.telefono = 'Usa solo dígitos, espacios, paréntesis, guiones o el prefijo + (7 a 25 caracteres).';
    }
  }

  return errors;
}

/**
 * Ejecuta peticiones JSON contra la API REST con cabecera `Authorization: Bearer` cuando corresponde.
 * @param {string} path
 * @param {{ method?: string, body?: unknown, auth?: boolean, headers?: Record<string, string> }} [options]
 * @returns {Promise<any>}
 */
export async function apiRequest(path, options = {}) {
  const { method = 'GET', body, auth = false, headers = {} } = options;
  const requestHeaders = {
    Accept: 'application/json',
    ...headers
  };

  if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json';
  }

  if (auth) {
    const token = getToken();
    if (!token) {
      const error = new Error('No hay una sesión activa.');
      error.code = 'SESION_EXPIRADA';
      error.status = 401;
      throw error;
    }
    requestHeaders.Authorization = `Bearer ${token}`;
  }

  let response;
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, {
      method,
      headers: requestHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
  } catch {
    const error = new Error('No pudimos conectar con el servidor de tcnocenter. Verifica tu conexión o intenta más tarde.');
    error.code = 'RED_NO_DISPONIBLE';
    error.status = 0;
    error.fieldErrors = {};
    throw error;
  }

  if (response.status === 204) {
    return null;
  }

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const parsed = parseApiError(payload, response.status);
    if (auth && response.status === 401) {
      clearSessionStorage();
      dispatchAuthChanged({ user: null, reason: 'expired' });
      parsed.code = 'SESION_EXPIRADA';
    }
    const err = new Error(parsed.message);
    err.code = parsed.code;
    err.status = parsed.status;
    err.fieldErrors = parsed.fieldErrors;
    throw err;
  }

  return payload;
}

/**
 * Resuelve la variante de catálogo correspondiente a un producto guardado en el carrito.
 * @param {Record<string, unknown>} product
 * @param {number} quantity
 * @returns {Promise<number>}
 */
export async function resolveVariantId(product, quantity) {
  const knownVariantId = product.varianteId || product.productoVarianteId;
  if (knownVariantId) return Number(knownVariantId);

  let detail = null;
  if (product.id != null) {
    try {
      detail = await apiRequest(`/api/v1/productos/${encodeURIComponent(product.id)}`, { auth: false });
    } catch {
      detail = null;
    }
  }

  if (!detail && (product.sku || product.name)) {
    const query = encodeURIComponent(product.sku || product.name);
    const page = await apiRequest(`/api/v1/productos?q=${query}`, { auth: false });
    const match = page?.content?.[0];
    if (match?.id) {
      detail = await apiRequest(`/api/v1/productos/${match.id}`, { auth: false });
    }
  }

  const variants = Array.isArray(detail?.variantes) ? detail.variantes : [];
  if (!variants.length) {
    throw new Error(`No encontramos variantes disponibles para ${product.name || 'este producto'}.`);
  }

  const wantedColor = String(product.selectedColor || '').trim().toLowerCase();
  const wantedStorage = Number(product.storage ?? product.almacenamiento ?? 0);
  const wantedRam = Number(product.ram ?? 0);
  const available = variants.filter((variant) => variant.disponible !== false &&
    Number(variant.stock || 0) >= quantity);
  const pool = available.length ? available : variants;
  const exact = pool.find((variant) => {
    const colorName = String(variant.color?.nombre || '').trim().toLowerCase();
    return (!wantedColor || colorName === wantedColor) &&
      (!wantedStorage || Number(variant.almacenamiento) === wantedStorage) &&
      (!wantedRam || Number(variant.ram) === wantedRam);
  });

  if (exact) return Number(exact.idVariante);

  const byColor = wantedColor
    ? pool.find((variant) => String(variant.color?.nombre || '').trim().toLowerCase() === wantedColor)
    : null;
  return Number((byColor || pool[0]).idVariante);
}

/**
 * Registra un nuevo cliente mediante `POST /api/v1/auth/registro`.
 * @param {{ nombreCompleto: string, correoElectronico: string, contrasena: string, telefono?: string }} solicitud
 */
export async function register({ nombreCompleto, correoElectronico, contrasena, telefono = '' }) {
  return apiRequest('/api/v1/auth/registro', {
    method: 'POST',
    body: {
      nombreCompleto: String(nombreCompleto || '').trim(),
      correoElectronico: normalizeEmail(correoElectronico),
      contrasena: String(contrasena || ''),
      telefono: String(telefono || '').trim() || null
    }
  });
}

/**
 * Inicia sesión con `POST /api/v1/auth/login` y persiste la sesión segura.
 * @param {{ correoElectronico: string, contrasena: string }} credenciales
 */
export async function login({ correoElectronico, contrasena }) {
  const data = await apiRequest('/api/v1/auth/login', {
    method: 'POST',
    body: {
      correoElectronico: normalizeEmail(correoElectronico),
      contrasena: String(contrasena || '')
    }
  });

  const user = saveSession({ token: data?.token, usuario: data?.usuario });
  dispatchAuthChanged({ user, reason: 'login' });
  return { ...data, usuario: user };
}

/**
 * Consulta el perfil real del usuario autenticado (`GET /api/v1/usuarios/perfil`).
 */
export async function fetchProfile() {
  const usuario = await apiRequest('/api/v1/usuarios/perfil', {
    method: 'GET',
    auth: true
  });
  const safeUser = saveSession({ usuario });
  dispatchAuthChanged({ user: safeUser, reason: 'profile-sync' });
  return safeUser;
}

/**
 * Actualiza los datos editables del usuario (`PUT /api/v1/usuarios/perfil`)
 * y renueva el JWT devuelto por el backend.
 * @param {{ nombreCompleto: string, correoElectronico: string, telefono?: string }} payload
 */
export async function updateProfile(payload) {
  const data = await apiRequest('/api/v1/usuarios/perfil', {
    method: 'PUT',
    auth: true,
    body: {
      nombreCompleto: String(payload?.nombreCompleto || '').trim(),
      correoElectronico: normalizeEmail(payload?.correoElectronico),
      telefono: String(payload?.telefono || '').trim() || null
    }
  });

  const safeUser = saveSession({ token: data?.token, usuario: data?.usuario });
  dispatchAuthChanged({ user: safeUser, reason: 'profile-updated' });
  return safeUser;
}

/**
 * Limpia por completo credenciales, perfil y cachés de sesión en `localStorage` y `sessionStorage`.
 */
export function clearSessionStorage() {
  try {
    [
      AUTH_TOKEN_KEY,
      CURRENT_USER_KEY,
      LEGACY_USERS_KEY,
      CART_STORAGE_KEY,
      HOME_CART_STORAGE_KEY,
      GUEST_CART_TOKEN_KEY
    ].forEach((key) => localStorage.removeItem(key));
  } catch (error) {
    console.error('No se pudo limpiar localStorage al cerrar sesión:', error);
  }

  try {
    sessionStorage.removeItem(AUTH_REDIRECT_KEY);
    sessionStorage.removeItem(LOGOUT_NOTICE_KEY);
  } catch (error) {
    console.error('No se pudo limpiar sessionStorage al cerrar sesión:', error);
  }
}

/**
 * Desvincula cualquier ítem del usuario anterior y genera un nuevo token de carrito invitado.
 * @returns {string} Nuevo UUID de invitado.
 */
export function resetCartToGuestState() {
  if (typeof window !== 'undefined' && typeof window.TcnoCart?.resetToGuest === 'function') {
    window.TcnoCart.resetToGuest();
  } else {
    try {
      localStorage.removeItem(CART_STORAGE_KEY);
      localStorage.removeItem(HOME_CART_STORAGE_KEY);
    } catch {
      // Continuar aun si storage está restringido
    }
  }

  const newGuestToken = createGuestCartUuid();
  try {
    localStorage.setItem(GUEST_CART_TOKEN_KEY, newGuestToken);
  } catch {
    // Ignorar si storage está deshabilitado
  }
  return newGuestToken;
}

/**
 * Cierra la sesión de forma segura: notifica al backend, limpia todo el almacenamiento,
 * reinicia el carrito a estado de invitado y redirige a la vista destino.
 * @param {{ redirectTo?: string, noticeMessage?: string }} [options]
 */
export async function logout(options = {}) {
  const {
    redirectTo = './index.html',
    noticeMessage = 'Has cerrado sesión correctamente. Tu carrito quedó listo para navegar como invitado.'
  } = options;

  const token = getToken();

  // Jhoiner - Inicio: cierre de sesión inmediato sin esperar al servidor
  clearSessionStorage();
  resetCartToGuestState();
  dispatchAuthChanged({ user: null, reason: 'logout' });

  if (noticeMessage) {
    try {
      sessionStorage.setItem(LOGOUT_NOTICE_KEY, noticeMessage);
    } catch {
      // Ignorar si sessionStorage no está disponible
    }
  }

  if (redirectTo && typeof window !== 'undefined') {
    window.location.replace(redirectTo);
  }

  if (token) {
    try {
      void fetch(`${getApiBaseUrl()}/api/v1/auth/logout`, {
        method: 'POST',
        keepalive: true,
        headers: {
          Authorization: `Bearer ${token}`
        }
      }).catch(() => {
        // El logout local ya finalizó; el backend puede fallar o tardar.
      });
    } catch {
      // El logout del lado cliente debe completarse incluso si el backend no responde o el token expiró.
    }
  }
  // Jhoiner - Fin: cierre de sesión inmediato sin esperar al servidor
}

/**
 * Protege rutas privadas (como `perfil.html`): si no hay sesión activa,
 * guarda la ruta solicitada y redirige al inicio con el modal de login abierto.
 * @param {{ redirectTo?: string }} [options]
 * @returns {boolean}
 */
export function requireAuth(options = {}) {
  if (isAuthenticated()) {
    return true;
  }

  const { redirectTo = './index.html?auth=login&reason=perfil' } = options;
  try {
    if (typeof window !== 'undefined') {
      sessionStorage.setItem(AUTH_REDIRECT_KEY, window.location.pathname + window.location.search);
    }
  } catch {
    // Continuar con la redirección
  }

  if (typeof window !== 'undefined') {
    window.location.replace(redirectTo);
  }
  return false;
}

const TcnoAuth = Object.freeze({
  getApiBaseUrl,
  normalizeEmail,
  sanitizeUser,
  getToken,
  getCurrentUser,
  isAuthenticated,
  getUserInitials,
  formatRegistrationDate,
  apiRequest,
  resolveVariantId,
  saveSession,
  parseApiError,
  validateProfilePayload,
  register,
  login,
  fetchProfile,
  updateProfile,
  clearSessionStorage,
  resetCartToGuestState,
  logout,
  requireAuth
});

if (typeof window !== 'undefined') {
  window.TcnoAuth = TcnoAuth;
}

export default TcnoAuth;
