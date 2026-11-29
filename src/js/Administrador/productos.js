// Fuente de productos compartida por el administrador y el catálogo.
const KEY = 'tcno_productos';
const JSON_URL = new URL('../../data/celulares.json', import.meta.url);

export const OPCIONES = {
  marcas: ['Samsung', 'Apple', 'Xiaomi', 'Motorola', 'Huawei', 'Tecno', 'Oppo', 'Infinix', 'Nubia'],
  almacenamientos: [64, 128, 256, 512],
  etiquetas: ['Nuevo', 'En oferta'],
  colores: {
    Negro: '#2B3440',
    Grafito: '#4A5967',
    Gris: '#79818A',
    Plata: '#D3D8DD',
    Blanco: '#E5E9EC',
    Celeste: '#8DBDE8',
    Azul: '#4F83E8',
    Verde: '#4CB782',
    Morado: '#8965E8',
    Rosado: '#EE82AE',
    Dorado: '#E8B84A',
    Rojo: '#E5484D'
  }
};

function normalizar(p) {
  return {
    ...p,
    categoria: p.categoria ?? 'Celulares',
    stock: p.stock ?? 10,
    activo: p.activo ?? true,
    colores: p.colores ?? [],
    imagenesPorColor: p.imagenesPorColor ?? {}
  };
}

export async function cargarProductos() {
  const resp = await fetch(JSON_URL);
  if (!resp.ok) throw new Error(`No se pudo cargar celulares.json (${resp.status}).`);
  const baseJson = (await resp.json()).map(normalizar);
  const basePorId = new Map(baseJson.map((item) => [item.id, item]));
  let productos = baseJson;
  let guardado;

  try {
    guardado = localStorage.getItem(KEY);
    if (guardado) {
      productos = JSON.parse(guardado).map((item) => {
        const base = basePorId.get(item.id);
        const esInfinixAntiguo = Boolean(base && item.id === 15 && item.modelo === 'Note 60 Pro');
        // Completa datos técnicos de copias antiguas que corresponden al mismo equipo.
        const ficha = esInfinixAntiguo || (item.sku && item.sku === base?.sku) ? base : undefined;
        return normalizar({
          ...item,
          modelo: esInfinixAntiguo ? base.modelo : item.modelo,
          sku: esInfinixAntiguo ? base.sku : item.sku,
          imagen: esInfinixAntiguo ? base.imagen : item.imagen,
          colores: (esInfinixAntiguo || !item.colores?.length) ? (base?.colores ?? []) : item.colores,
          imagenesPorColor:
            (!esInfinixAntiguo && item.imagenesPorColor && Object.keys(item.imagenesPorColor).length)
              ? item.imagenesPorColor
              : (base?.imagenesPorColor ?? {}),
          pantalla: esInfinixAntiguo ? ficha.pantalla : (item.pantalla || ficha?.pantalla),
          camaraPrincipal: esInfinixAntiguo ? ficha.camaraPrincipal : (item.camaraPrincipal ?? ficha?.camaraPrincipal),
          fuenteEspecificaciones: esInfinixAntiguo
            ? ficha.fuenteEspecificaciones
            : (item.fuenteEspecificaciones || ficha?.fuenteEspecificaciones)
        });
      });
    }
  } catch {
    // Si el almacenamiento está dañado o deshabilitado, se usa el JSON.
  }

  try {
    const actualizado = JSON.stringify(productos);
    if (actualizado !== guardado) localStorage.setItem(KEY, actualizado);
  } catch {
    // La tienda puede mostrar el catálogo aunque el navegador bloquee el guardado.
  }
  return productos;
}

export function guardarProductos(lista) {
  localStorage.setItem(KEY, JSON.stringify(lista));
}

export function reiniciarProductos() {
  localStorage.removeItem(KEY);
}

