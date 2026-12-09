import TcnoAuth from './auth.js';

const CONTACTO_PATH = '/api/v1/contacto';

document.addEventListener('tcno:components-ready', () => {
  document.querySelectorAll('.tcno-footer a[href]').forEach((link) => {
    if (['http:', 'https:'].includes(link.protocol) &&
        (link.pathname !== location.pathname || link.origin !== location.origin) &&
        !link.getAttribute('href').startsWith('#')) {
      link.target = '_blank';
      link.relList.add('noopener');
    }
  });
});

// Referencias al formulario y al contenedor donde se muestra el mensaje
const form = document.querySelector('.form-card');
const status = document.getElementById('form-status');
const message = document.getElementById('mensaje');
const count = document.getElementById('message-count');

function updateMessageCount() {
  count.value = message.value.length + ' / ' + message.maxLength;
}

message.addEventListener('input', updateMessageCount);
window.addEventListener('pageshow', updateMessageCount);

// Guarda el temporizador que oculta el mensaje, para poder cancelarlo si hace falta
let hideTimer;

const MENSAJE_GENERICO = 'No pudimos enviar tu mensaje. Inténtalo de nuevo o escríbenos por WhatsApp.';

// Nombres de los campos del backend (ContactoRequest) en español
const CAMPOS = {
  nombre: 'Nombre completo',
  correo: 'Correo electrónico',
  telefono: 'Teléfono',
  motivo: 'Motivo de contacto',
  mensaje: 'Mensaje'
};

// Convierte los errores de validación del backend (ApiError.details) en un texto legible
function textoErroresCampo(fieldErrors) {
  return Object.entries(fieldErrors || {})
    .map(([campo, detalle]) => `${CAMPOS[campo] || campo}: ${detalle}.`.replace(/\.\.$/, '.'))
    .join(' ');
}

// Se ejecuta cuando el usuario envía el formulario
form.addEventListener('submit', async (e) => {
  // Evita el envío normal, que redirigiría al usuario a otra página
  e.preventDefault();

  const btn = form.querySelector('button[type="submit"]');
  const buttonLabel = btn.querySelector('span');

  // Cancela cualquier temporizador anterior y limpia el mensaje previo
  clearTimeout(hideTimer);
  status.textContent = '';
  status.className = '';

  // Deshabilita el botón mientras se envía, para evitar envíos duplicados
  btn.disabled = true;
  buttonLabel.textContent = 'Enviando...';

  // Cuerpo JSON con los nombres que espera ContactoRequest
  const data = new FormData(form);
  const payload = {
    nombre: String(data.get('nombre') || '').trim(),
    correo: String(data.get('correo') || '').trim().toLowerCase(),
    telefono: String(data.get('telefono') || '').trim() || null,
    motivo: String(data.get('motivo') || ''),
    mensaje: String(data.get('mensaje') || '').trim()
  };

  try {
    let res;
    try {
      res = await fetch(`${TcnoAuth.getApiBaseUrl()}${CONTACTO_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload)
      });
    } catch {
      throw new Error('No pudimos conectar con el servidor.');
    }

    // Si el backend responde con error, arma un mensaje en español y salta al catch
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      const parsed = TcnoAuth.parseApiError(body, res.status);
      console.error('El backend respondió', res.status, body);
      const detalle = textoErroresCampo(parsed.fieldErrors);
      throw new Error(detalle || (res.status >= 500 ? '' : parsed.message));
    }

    // Éxito (201 Created): muestra la alerta verde
    status.className = 'is-success';
    status.textContent = '¡Gracias! Recibimos tu mensaje y te responderemos pronto.';

    // Limpia los campos del formulario
    form.reset();
    updateMessageCount();

    // Oculta el mensaje automáticamente a los 6 segundos
    hideTimer = setTimeout(() => {
      status.textContent = '';
      status.className = '';
    }, 6000);
  } catch (err) {
    // Los campos NO se limpian, para que el usuario pueda reintentar
    console.error('Error al enviar:', err);
    status.className = 'is-error';
    status.textContent = err.message
      ? `No pudimos enviar tu mensaje. ${err.message}`
      : MENSAJE_GENERICO;
  } finally {
    // Siempre, haya éxito o error, vuelve a habilitar el botón
    btn.disabled = false;
    buttonLabel.textContent = 'Enviar mensaje';
  }
});
