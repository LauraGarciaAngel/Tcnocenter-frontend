# Tcnocenter Backend — Arquitectura, Modelo de Variantes (estilo MercadoLibre) y Código Base

Documento de diseño y código base antes de iniciar la implementación en `tcnocenter-backend` (Java 21 · Spring Boot 4.2.0 · PostgreSQL · Maven).

---

## 1. Diagnóstico y SQL Corregido

### 1.1 Decisión clave: `producto_colores` → `producto_variantes`

Conviene **renombrar** la tabla a `producto_variantes` (con PK `id_producto_variante`):
- Antes la tabla solo diferenciaba colores; ahora cada fila es un **SKU vendible** definido por la tupla `(id_producto, almacenamiento, ram, id_color)` con su propio precio, stock e imagen.
- Como la base de datos aún no está en producción y estamos construyendo la migración inicial `V1__init_schema.sql`, el costo de renombrar es cero y evita arrastrar un nombre confuso en `items_carritos`, `items_pedidos` y todas las clases Java.

### 1.2 Incongruencias corregidas en el modelo

| Área | Problema anterior | Corrección aplicada en `V1` |
|---|---|---|
| Variantes | Faltaba `ram`; unicidad era `(id_producto, id_color, almacenamiento)` | Se renombra a `producto_variantes`, se agrega `ram INTEGER NOT NULL CHECK (ram > 0)`, `sku_variante UNIQUE` opcional y `UNIQUE (id_producto, almacenamiento, ram, id_color)`. |
| Trigger de stock | Solo escuchaba `id_producto, stock` sobre `producto_colores` | Ahora escucha `INSERT`, `DELETE` y `UPDATE OF id_producto, stock, estado` en `producto_variantes` y suma únicamente variantes con `estado = TRUE`. |
| `carritos` | Posible campo `cantidad` sobrante en diagramas previos | Se mantiene limpio: la cantidad vive exclusivamente en `items_carritos`. Se conserva la restricción XOR `(id_usuario IS NULL) <> (token_invitado IS NULL)` y el índice único parcial de 1 carrito activo por usuario. |
| `resenas` | Riesgo de `ñ`, `creado_en` duplicado o FK inconsistente | Nombre estandarizado `resenas`, una sola columna `creado_en`, `id_producto` y `id_usuario` consistentes y `UNIQUE (id_usuario, id_producto)`. |
| Flujo de compra | Faltaban tablas de pedidos y formulario de contacto | Se agregan `pedidos`, `items_pedidos` (con snapshot de `nombre_producto`, `sku_variante`, `color`, `almacenamiento`, `ram` y `precio_unitario`) y `mensajes_contacto`. |
| Flyway | `data_base_tcnocenter.sql` terminaba con `COMMIT;` suelto y `insert_tcnocenter.sql` tenía `BEGIN/COMMIT` | Se eliminan `BEGIN;` y `COMMIT;` porque Flyway envuelve automáticamente cada migración en su propia transacción. |

### 1.3 Cómo opera la lógica de selección en cascada (estilo MercadoLibre)

```
Almacenamiento (ej. 512 GB) ──► RAM disponible (ej. 12 GB, 16 GB) ──► Color disponible (ej. Negro, Plata) ──► Variante exacta (idVariante, precio, stock, imagen)
```

1. **PostgreSQL** guarda el producto padre en `productos` (datos comunes: marca, modelo, pantalla, cámara, SO) y cada combinación vendible en `producto_variantes` con `UNIQUE (id_producto, almacenamiento, ram, id_color)`. El trigger recalcula `productos.stock_total` automáticamente y la columna generada `descuento` calcula el porcentaje sin duplicar lógica en Java.
2. **Spring Boot (`GET /api/v1/productos/{id}`)** hace una sola consulta (`@EntityGraph` para traer producto + marca + categoría + etiqueta + variantes + colores sin problema N+1) y devuelve dos bloques complementarios:
   - `opcionesDisponibles`: listas ordenadas y sin duplicados de `almacenamientos`, `rams` y `colores` (con `codigoHex`) que existen en ese producto, para pintar los botones del selector.
   - `variantes`: lista completa de combinaciones activas con `idVariante`, `precio`, `precioAnterior`, `descuento`, `stock`, `disponible` (`stock > 0`) e `imagenUrl`.
3. **Frontend (`producto.html`)** trabaja **en memoria** con esa única respuesta (cero llamadas extra al hacer clic):
   - Al elegir **Almacenamiento** (ej. `512 GB`), filtra `variantes` para habilitar solo las **RAM** existentes para `512 GB`.
   - Al elegir **RAM** (ej. `12 GB`), filtra `variantes` para habilitar los **Colores** válidos y marca visualmente como *Agotado* aquellos donde `disponible === false` (`stock === 0`).
   - Con los 3 valores seleccionados identifica la única `variante` exacta, actualiza precio, descuento, stock e imagen, y guarda su `idVariante` para enviar al carrito (`POST /api/v1/carritos/actual/items`).
4. **Seguridad en checkout**: al crear el pedido (`POST /api/v1/pedidos`), Spring Boot ignora cualquier precio enviado por el cliente, bloquea la fila en `producto_variantes` (`PESSIMISTIC_WRITE`), valida `stock >= cantidad`, descuenta stock y congela un snapshot en `items_pedidos`.

---

### 1.4 Script DDL completo — `src/main/resources/db/migration/V1__init_schema.sql`

```sql
-- ============================================================================
-- V1__init_schema.sql
-- Esquema base de Tcnocenter (PostgreSQL) con variantes combinadas tipo MercadoLibre
-- ============================================================================

-- 1. ROLES Y USUARIOS
CREATE TABLE roles (
    id_rol      BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    nombre      VARCHAR(100) NOT NULL UNIQUE,
    descripcion VARCHAR(255),
    creado_en   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE usuarios (
    id_usuario         BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    id_rol             BIGINT NOT NULL REFERENCES roles(id_rol) ON DELETE RESTRICT,
    nombre_completo    VARCHAR(255) NOT NULL,
    correo_electronico VARCHAR(255) NOT NULL,
    contrasena_hash    TEXT NOT NULL,
    telefono           VARCHAR(25),
    estado             BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT usuarios_correo_minusculas CHECK (
        correo_electronico = LOWER(correo_electronico)
    )
);

CREATE UNIQUE INDEX usuarios_correo_unico ON usuarios(LOWER(correo_electronico));
CREATE INDEX usuarios_id_rol_idx ON usuarios(id_rol);

-- 2. MAESTROS DEL CATÁLOGO
CREATE TABLE marcas (
    id_marca BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    nombre   VARCHAR(100) NOT NULL UNIQUE,
    logo_url TEXT,
    estado   BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE categorias (
    id_categoria BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    nombre       VARCHAR(100) NOT NULL UNIQUE,
    estado       BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE colores (
    id_color   BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    nombre     VARCHAR(80) NOT NULL UNIQUE,
    codigo_hex CHAR(7),
    CONSTRAINT colores_hex_valido CHECK (
        codigo_hex IS NULL OR codigo_hex ~ '^#[0-9A-Fa-f]{6}$'
    )
);

CREATE TABLE etiquetas (
    id_etiqueta  BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    nombre       VARCHAR(80) NOT NULL UNIQUE,
    color        VARCHAR(30),
    etiqueta_url TEXT,
    estado       BOOLEAN NOT NULL DEFAULT TRUE
);

-- 3. PRODUCTOS Y VARIANTES COMBINADAS (ALMACENAMIENTO + RAM + COLOR)
CREATE TABLE productos (
    id_producto    BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    id_marca       BIGINT NOT NULL REFERENCES marcas(id_marca) ON DELETE RESTRICT,
    id_etiqueta    BIGINT REFERENCES etiquetas(id_etiqueta) ON DELETE SET NULL,
    id_categoria   BIGINT NOT NULL REFERENCES categorias(id_categoria) ON DELETE RESTRICT,
    nombre         VARCHAR(255) NOT NULL,
    modelo         VARCHAR(160) NOT NULL,
    sku            VARCHAR(100) UNIQUE,
    descripcion    TEXT,
    camara         NUMERIC(7, 2),
    os             VARCHAR(80),
    stock_total    BIGINT NOT NULL DEFAULT 0,
    estado         BOOLEAN NOT NULL DEFAULT TRUE,
    producto_url   TEXT,
    pantalla       VARCHAR(100),
    creado_en      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT productos_marca_modelo_unico UNIQUE (id_marca, modelo),
    CONSTRAINT productos_camara_no_negativa CHECK (camara IS NULL OR camara >= 0),
    CONSTRAINT productos_stock_no_negativo CHECK (stock_total >= 0)
);

CREATE INDEX productos_marca_idx     ON productos(id_marca);
CREATE INDEX productos_categoria_idx ON productos(id_categoria);
CREATE INDEX productos_etiqueta_idx  ON productos(id_etiqueta);
CREATE INDEX productos_estado_idx    ON productos(estado);

CREATE TABLE producto_variantes (
    id_producto_variante BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    id_producto          BIGINT NOT NULL REFERENCES productos(id_producto) ON DELETE CASCADE,
    id_color             BIGINT NOT NULL REFERENCES colores(id_color) ON DELETE RESTRICT,
    almacenamiento       INTEGER NOT NULL,
    ram                  INTEGER NOT NULL,
    sku_variante         VARCHAR(100) UNIQUE,
    precio               NUMERIC(14, 2) NOT NULL,
    precio_anterior      NUMERIC(14, 2),
    descuento            NUMERIC(5, 2) GENERATED ALWAYS AS (
        CASE
            WHEN precio_anterior IS NULL OR precio_anterior <= 0 THEN 0
            ELSE ROUND((precio_anterior - precio) * 100.0 / precio_anterior, 2)
        END
    ) STORED,
    imagen_url           TEXT,
    stock                INTEGER NOT NULL DEFAULT 0,
    estado               BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT producto_variante_unica UNIQUE (id_producto, almacenamiento, ram, id_color),
    CONSTRAINT producto_variante_almacenamiento_positivo CHECK (almacenamiento > 0),
    CONSTRAINT producto_variante_ram_positiva CHECK (ram > 0),
    CONSTRAINT producto_variante_precio_no_negativo CHECK (precio >= 0),
    CONSTRAINT producto_variante_precio_anterior_valido CHECK (
        precio_anterior IS NULL OR precio_anterior > precio
    ),
    CONSTRAINT producto_variante_stock_no_negativo CHECK (stock >= 0)
);

CREATE INDEX producto_variantes_producto_idx ON producto_variantes(id_producto);
CREATE INDEX producto_variantes_color_idx    ON producto_variantes(id_color);
CREATE INDEX producto_variantes_filtros_idx  ON producto_variantes(almacenamiento, ram, precio);

-- 4. CARRITOS E ÍTEMS DE CARRITO (SIN CAMPO cantidad EN carritos)
CREATE TABLE carritos (
    id_carrito     BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    id_usuario     BIGINT REFERENCES usuarios(id_usuario) ON DELETE CASCADE,
    token_invitado UUID UNIQUE,
    estado         VARCHAR(20) NOT NULL DEFAULT 'activo',
    creado_en      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT carritos_estado_valido CHECK (
        estado IN ('activo', 'abandonado', 'convertido')
    ),
    CONSTRAINT carritos_propietario_requerido CHECK (
        (id_usuario IS NULL) <> (token_invitado IS NULL)
    )
);

CREATE UNIQUE INDEX carritos_un_activo_por_usuario
    ON carritos(id_usuario) WHERE id_usuario IS NOT NULL AND estado = 'activo';

CREATE TABLE items_carritos (
    id_item_carrito      BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    id_carrito           BIGINT NOT NULL REFERENCES carritos(id_carrito) ON DELETE CASCADE,
    producto_variante_id BIGINT NOT NULL
        REFERENCES producto_variantes(id_producto_variante) ON DELETE RESTRICT,
    cantidad             INTEGER NOT NULL,
    precio_unitario      NUMERIC(14, 2) NOT NULL,
    creado_en            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT carrito_producto_variante_unico UNIQUE (id_carrito, producto_variante_id),
    CONSTRAINT items_carritos_cantidad_positiva CHECK (cantidad > 0),
    CONSTRAINT items_carritos_precio_no_negativo CHECK (precio_unitario >= 0)
);

CREATE INDEX items_carritos_carrito_idx  ON items_carritos(id_carrito);
CREATE INDEX items_carritos_variante_idx ON items_carritos(producto_variante_id);

-- 5. PEDIDOS E ÍTEMS DE PEDIDO (CHECKOUT EXIGE CUENTA + SNAPSHOT COMPLETO)
CREATE TABLE pedidos (
    id_pedido           BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    numero_pedido       VARCHAR(30) NOT NULL UNIQUE,
    id_usuario          BIGINT NOT NULL REFERENCES usuarios(id_usuario) ON DELETE RESTRICT,
    estado              VARCHAR(20) NOT NULL DEFAULT 'pendiente',
    subtotal            NUMERIC(14, 2) NOT NULL,
    total               NUMERIC(14, 2) NOT NULL,
    nombre_destinatario VARCHAR(255) NOT NULL,
    telefono_contacto   VARCHAR(25),
    direccion_envio     VARCHAR(255) NOT NULL,
    ciudad              VARCHAR(100) NOT NULL,
    creado_en           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT pedidos_estado_valido CHECK (
        estado IN ('pendiente', 'pagado', 'enviado', 'completado', 'cancelado')
    ),
    CONSTRAINT pedidos_montos_no_negativos CHECK (subtotal >= 0 AND total >= 0)
);

CREATE INDEX pedidos_usuario_idx ON pedidos(id_usuario);
CREATE INDEX pedidos_estado_idx  ON pedidos(estado, creado_en DESC);

CREATE TABLE items_pedidos (
    id_item_pedido       BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    id_pedido            BIGINT NOT NULL REFERENCES pedidos(id_pedido) ON DELETE CASCADE,
    producto_variante_id BIGINT NOT NULL
        REFERENCES producto_variantes(id_producto_variante) ON DELETE RESTRICT,
    nombre_producto      VARCHAR(255) NOT NULL,
    sku_variante         VARCHAR(100),
    color                VARCHAR(80) NOT NULL,
    almacenamiento       INTEGER NOT NULL,
    ram                  INTEGER NOT NULL,
    cantidad             INTEGER NOT NULL,
    precio_unitario      NUMERIC(14, 2) NOT NULL,
    subtotal             NUMERIC(14, 2) GENERATED ALWAYS AS (cantidad * precio_unitario) STORED,
    CONSTRAINT items_pedidos_cantidad_positiva CHECK (cantidad > 0),
    CONSTRAINT items_pedidos_precio_no_negativo CHECK (precio_unitario >= 0),
    CONSTRAINT items_pedidos_almacenamiento_positivo CHECK (almacenamiento > 0),
    CONSTRAINT items_pedidos_ram_positiva CHECK (ram > 0)
);

CREATE INDEX items_pedidos_pedido_idx   ON items_pedidos(id_pedido);
CREATE INDEX items_pedidos_variante_idx ON items_pedidos(producto_variante_id);

-- 6. RESEÑAS (SIN Ñ, SIN COLUMNAS DUPLICADAS)
CREATE TABLE resenas (
    id_resena   BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    id_usuario  BIGINT NOT NULL REFERENCES usuarios(id_usuario) ON DELETE RESTRICT,
    id_producto BIGINT NOT NULL REFERENCES productos(id_producto) ON DELETE RESTRICT,
    comentario  TEXT,
    puntuacion  NUMERIC(2, 1) NOT NULL,
    estado      VARCHAR(20) NOT NULL DEFAULT 'pendiente',
    creado_en   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT resenas_usuario_producto_unicos UNIQUE (id_usuario, id_producto),
    CONSTRAINT resenas_puntuacion_valida CHECK (puntuacion >= 1 AND puntuacion <= 5),
    CONSTRAINT resenas_estado_valido CHECK (
        estado IN ('pendiente', 'publicada', 'rechazada')
    )
);

CREATE INDEX resenas_producto_estado_idx ON resenas(id_producto, estado);

-- 7. MENSAJES DE CONTACTO (REEMPLAZA FORMSPREE)
CREATE TABLE mensajes_contacto (
    id_mensaje BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    nombre     VARCHAR(255) NOT NULL,
    correo     VARCHAR(255) NOT NULL,
    telefono   VARCHAR(25),
    motivo     VARCHAR(40) NOT NULL,
    mensaje    VARCHAR(500) NOT NULL,
    leido      BOOLEAN NOT NULL DEFAULT FALSE,
    creado_en  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT contacto_motivo_valido CHECK (
        motivo IN (
            'Asesoría de compra',
            'Consulta sobre un pedido',
            'Soporte y garantías',
            'Otro motivo'
        )
    ),
    CONSTRAINT contacto_mensaje_longitud CHECK (char_length(mensaje) BETWEEN 1 AND 500)
);

-- 8. FUNCIÓN Y TRIGGER PARA SINCRONIZAR productos.stock_total
-- Suma el stock de las variantes activas del producto y bloquea la fila padre
-- para evitar condiciones de carrera en actualizaciones concurrentes.
CREATE FUNCTION recalcular_stock_total(p_id_producto BIGINT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
    v_stock_total BIGINT;
BEGIN
    PERFORM 1
      FROM productos
     WHERE id_producto = p_id_producto
     FOR UPDATE;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    SELECT COALESCE(SUM(stock), 0)
      INTO v_stock_total
      FROM producto_variantes
     WHERE id_producto = p_id_producto
       AND estado = TRUE;

    UPDATE productos
       SET stock_total = v_stock_total,
           actualizado_en = NOW()
     WHERE id_producto = p_id_producto;
END;
$$;

CREATE FUNCTION sincronizar_stock_total_producto()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM recalcular_stock_total(OLD.id_producto);
        RETURN OLD;
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.id_producto <> NEW.id_producto THEN
            IF OLD.id_producto < NEW.id_producto THEN
                PERFORM recalcular_stock_total(OLD.id_producto);
                PERFORM recalcular_stock_total(NEW.id_producto);
            ELSE
                PERFORM recalcular_stock_total(NEW.id_producto);
                PERFORM recalcular_stock_total(OLD.id_producto);
            END IF;
        ELSE
            PERFORM recalcular_stock_total(NEW.id_producto);
        END IF;
        RETURN NEW;
    ELSE
        PERFORM recalcular_stock_total(NEW.id_producto);
        RETURN NEW;
    END IF;
END;
$$;

CREATE TRIGGER producto_variantes_actualizar_stock_total
AFTER INSERT OR UPDATE OF id_producto, stock, estado OR DELETE ON producto_variantes
FOR EACH ROW
EXECUTE FUNCTION sincronizar_stock_total_producto();
```

---

### 1.5 Script de datos iniciales actualizado — `src/main/resources/db/migration/V2__seed_data.sql`

Incluye los **16 productos originales** con valores reales de `ram` y `os`, y **4 productos con múltiples combinaciones** de almacenamiento + RAM + color (incluida una variante agotada `stock = 0` en el Galaxy S24 Ultra y dos opciones de RAM para un mismo almacenamiento en el Nubia Red Magic 9 Pro) para probar todos los escenarios del selector en cascada:

```sql
-- ============================================================================
-- V2__seed_data.sql
-- Datos maestros y 16 smartphones con RAM y combinaciones estilo MercadoLibre
-- ============================================================================

-- 1. ROLES
INSERT INTO roles (nombre, descripcion) VALUES
('cliente', 'Usuario normal que puede comprar'),
('admin',   'Administrador con acceso total al sistema');

-- 2. MARCAS
INSERT INTO marcas (nombre) VALUES
('Samsung'), ('Apple'), ('Xiaomi'), ('Motorola'), ('Huawei'),
('Tecno'), ('Oppo'), ('Infinix'), ('Nubia');

-- 3. CATEGORÍAS
INSERT INTO categorias (nombre) VALUES
('Celulares');

-- 4. ETIQUETAS
INSERT INTO etiquetas (nombre, color) VALUES
('En oferta', '#E53935'),
('Nuevo',     '#43A047');

-- 5. COLORES (fuente de verdad en BD)
INSERT INTO colores (nombre, codigo_hex) VALUES
('Dorado',  '#D4AF37'),
('Gris',    '#808080'),
('Negro',   '#000000'),
('Morado',  '#800080'),
('Azul',    '#2196F3'),
('Blanco',  '#FFFFFF'),
('Celeste', '#87CEEB'),
('Grafito', '#383838'),
('Rosado',  '#FFC0CB'),
('Verde',   '#4CAF50'),
('Rojo',    '#F44336'),
('Plata',   '#C0C0C0');

-- 6. PRODUCTOS + VARIANTES

-- 1. Samsung Galaxy S24 Ultra [MULTI-COMBINACIÓN: 256GB/12GB y 512GB/12GB + color agotado]
INSERT INTO productos (id_marca, id_etiqueta, id_categoria, nombre, modelo, sku, camara, os, pantalla, producto_url)
VALUES (
    (SELECT id_marca FROM marcas WHERE nombre = 'Samsung'),
    (SELECT id_etiqueta FROM etiquetas WHERE nombre = 'En oferta'),
    (SELECT id_categoria FROM categorias WHERE nombre = 'Celulares'),
    'Samsung Galaxy S24 Ultra', 'Galaxy S24 Ultra', 'SM-S928B', 200, 'Android', '6,8″ AMOLED',
    '../assets/images/celulares/01-samsung-galaxy-s24-ultra.jpg'
);

INSERT INTO producto_variantes (id_producto, id_color, almacenamiento, ram, sku_variante, precio, precio_anterior, imagen_url, stock) VALUES
((SELECT id_producto FROM productos WHERE sku = 'SM-S928B'), (SELECT id_color FROM colores WHERE nombre = 'Dorado'), 256, 12, 'SM-S928B-256-12-DOR', 4500000, 5000000, '../assets/images/celulares/01-samsung-galaxy-s24-ultra.jpg', 4),
((SELECT id_producto FROM productos WHERE sku = 'SM-S928B'), (SELECT id_color FROM colores WHERE nombre = 'Gris'),   256, 12, 'SM-S928B-256-12-GRI', 4500000, 5000000, '../assets/images/celulares/01-samsung-galaxy-s24-ultra-gris.jpg', 4),
((SELECT id_producto FROM productos WHERE sku = 'SM-S928B'), (SELECT id_color FROM colores WHERE nombre = 'Negro'),  256, 12, 'SM-S928B-256-12-NEG', 4500000, 5000000, '../assets/images/celulares/01-samsung-galaxy-s24-ultra-negro.jpg', 4),
((SELECT id_producto FROM productos WHERE sku = 'SM-S928B'), (SELECT id_color FROM colores WHERE nombre = 'Morado'), 256, 12, 'SM-S928B-256-12-MOR', 4500000, 5000000, '../assets/images/celulares/01-samsung-galaxy-s24-ultra-morado.jpg', 3),
-- Variantes 512 GB / 12 GB (Dorado en stock 0 para probar selector agotado)
((SELECT id_producto FROM productos WHERE sku = 'SM-S928B'), (SELECT id_color FROM colores WHERE nombre = 'Negro'),  512, 12, 'SM-S928B-512-12-NEG', 5200000, 5600000, '../assets/images/celulares/01-samsung-galaxy-s24-ultra-negro.jpg', 3),
((SELECT id_producto FROM productos WHERE sku = 'SM-S928B'), (SELECT id_color FROM colores WHERE nombre = 'Gris'),   512, 12, 'SM-S928B-512-12-GRI', 5200000, 5600000, '../assets/images/celulares/01-samsung-galaxy-s24-ultra-gris.jpg', 2),
((SELECT id_producto FROM productos WHERE sku = 'SM-S928B'), (SELECT id_color FROM colores WHERE nombre = 'Dorado'), 512, 12, 'SM-S928B-512-12-DOR', 5200000, 5600000, '../assets/images/celulares/01-samsung-galaxy-s24-ultra.jpg', 0);

-- 2. Apple iPhone 15 Pro [MULTI-COMBINACIÓN: 128GB, 256GB y 512GB / 8GB RAM]
INSERT INTO productos (id_marca, id_etiqueta, id_categoria, nombre, modelo, sku, camara, os, pantalla, producto_url)
VALUES (
    (SELECT id_marca FROM marcas WHERE nombre = 'Apple'),
    (SELECT id_etiqueta FROM etiquetas WHERE nombre = 'Nuevo'),
    (SELECT id_categoria FROM categorias WHERE nombre = 'Celulares'),
    'Apple iPhone 15 Pro', 'iPhone 15 Pro', 'A3101', 48, 'iOS', '6,1″ OLED',
    '../assets/images/celulares/02-apple-iphone-15-pro.jpg'
);

INSERT INTO producto_variantes (id_producto, id_color, almacenamiento, ram, sku_variante, precio, precio_anterior, imagen_url, stock) VALUES
((SELECT id_producto FROM productos WHERE sku = 'A3101'), (SELECT id_color FROM colores WHERE nombre = 'Negro'),  128, 8, 'A3101-128-8-NEG', 4200000, NULL, '../assets/images/celulares/02-apple-iphone-15-pro-negro.jpg', 5),
((SELECT id_producto FROM productos WHERE sku = 'A3101'), (SELECT id_color FROM colores WHERE nombre = 'Azul'),   128, 8, 'A3101-128-8-AZU', 4200000, NULL, '../assets/images/celulares/02-apple-iphone-15-pro.jpg', 3),
((SELECT id_producto FROM productos WHERE sku = 'A3101'), (SELECT id_color FROM colores WHERE nombre = 'Azul'),   256, 8, 'A3101-256-8-AZU', 4700000, NULL, '../assets/images/celulares/02-apple-iphone-15-pro.jpg', 4),
((SELECT id_producto FROM productos WHERE sku = 'A3101'), (SELECT id_color FROM colores WHERE nombre = 'Gris'),   256, 8, 'A3101-256-8-GRI', 4700000, NULL, '../assets/images/celulares/02-apple-iphone-15-pro-gris.jpg', 4),
((SELECT id_producto FROM productos WHERE sku = 'A3101'), (SELECT id_color FROM colores WHERE nombre = 'Blanco'), 256, 8, 'A3101-256-8-BLA', 4700000, NULL, '../assets/images/celulares/02-apple-iphone-15-pro-blanco.jpg', 4),
((SELECT id_producto FROM productos WHERE sku = 'A3101'), (SELECT id_color FROM colores WHERE nombre = 'Negro'),  256, 8, 'A3101-256-8-NEG', 4700000, NULL, '../assets/images/celulares/02-apple-iphone-15-pro-negro.jpg', 3),
((SELECT id_producto FROM productos WHERE sku = 'A3101'), (SELECT id_color FROM colores WHERE nombre = 'Gris'),   512, 8, 'A3101-512-8-GRI', 5500000, NULL, '../assets/images/celulares/02-apple-iphone-15-pro-gris.jpg', 2),
((SELECT id_producto FROM productos WHERE sku = 'A3101'), (SELECT id_color FROM colores WHERE nombre = 'Blanco'), 512, 8, 'A3101-512-8-BLA', 5500000, NULL, '../assets/images/celulares/02-apple-iphone-15-pro-blanco.jpg', 2);

-- 3. Samsung Galaxy S24
INSERT INTO productos (id_marca, id_etiqueta, id_categoria, nombre, modelo, sku, camara, os, pantalla, producto_url)
VALUES (
    (SELECT id_marca FROM marcas WHERE nombre = 'Samsung'),
    (SELECT id_etiqueta FROM etiquetas WHERE nombre = 'En oferta'),
    (SELECT id_categoria FROM categorias WHERE nombre = 'Celulares'),
    'Samsung Galaxy S24', 'Galaxy S24', 'SM-S921B', 50, 'Android', '6,2″ AMOLED',
    '../assets/images/celulares/03-samsung-galaxy-s24.jpg'
);

INSERT INTO producto_variantes (id_producto, id_color, almacenamiento, ram, sku_variante, precio, precio_anterior, imagen_url, stock) VALUES
((SELECT id_producto FROM productos WHERE sku = 'SM-S921B'), (SELECT id_color FROM colores WHERE nombre = 'Negro'),  128, 8, 'SM-S921B-128-8-NEG', 3400000, 4000000, '../assets/images/celulares/03-samsung-galaxy-s24.jpg', 4),
((SELECT id_producto FROM productos WHERE sku = 'SM-S921B'), (SELECT id_color FROM colores WHERE nombre = 'Gris'),   128, 8, 'SM-S921B-128-8-GRI', 3400000, 4000000, '../assets/images/celulares/03-samsung-galaxy-s24-gris.jpg', 4),
((SELECT id_producto FROM productos WHERE sku = 'SM-S921B'), (SELECT id_color FROM colores WHERE nombre = 'Morado'), 128, 8, 'SM-S921B-128-8-MOR', 3400000, 4000000, '../assets/images/celulares/03-samsung-galaxy-s24-morado.jpg', 4),
((SELECT id_producto FROM productos WHERE sku = 'SM-S921B'), (SELECT id_color FROM colores WHERE nombre = 'Dorado'), 128, 8, 'SM-S921B-128-8-DOR', 3400000, 4000000, '../assets/images/celulares/03-samsung-galaxy-s24-dorado.jpg', 3);

-- 4. Samsung Galaxy A55 5G
INSERT INTO productos (id_marca, id_etiqueta, id_categoria, nombre, modelo, sku, camara, os, pantalla, producto_url)
VALUES (
    (SELECT id_marca FROM marcas WHERE nombre = 'Samsung'),
    (SELECT id_etiqueta FROM etiquetas WHERE nombre = 'Nuevo'),
    (SELECT id_categoria FROM categorias WHERE nombre = 'Celulares'),
    'Samsung Galaxy A55 5G', 'Galaxy A55 5G', 'SM-A556B', 50, 'Android', '6,6″ AMOLED',
    '../assets/images/celulares/04-samsung-galaxy-a55-5g.jpg'
);

INSERT INTO producto_variantes (id_producto, id_color, almacenamiento, ram, sku_variante, precio, precio_anterior, imagen_url, stock) VALUES
((SELECT id_producto FROM productos WHERE sku = 'SM-A556B'), (SELECT id_color FROM colores WHERE nombre = 'Celeste'), 256, 8, 'SM-A556B-256-8-CEL', 1600000, NULL, '../assets/images/celulares/04-samsung-galaxy-a55-5g.jpg', 4),
((SELECT id_producto FROM productos WHERE sku = 'SM-A556B'), (SELECT id_color FROM colores WHERE nombre = 'Morado'),  256, 8, 'SM-A556B-256-8-MOR', 1600000, NULL, '../assets/images/celulares/04-samsung-galaxy-a55-5g-morado.jpg', 4),
((SELECT id_producto FROM productos WHERE sku = 'SM-A556B'), (SELECT id_color FROM colores WHERE nombre = 'Grafito'), 256, 8, 'SM-A556B-256-8-GRA', 1600000, NULL, '../assets/images/celulares/04-samsung-galaxy-a55-5g-grafito.jpg', 4),
((SELECT id_producto FROM productos WHERE sku = 'SM-A556B'), (SELECT id_color FROM colores WHERE nombre = 'Dorado'),  256, 8, 'SM-A556B-256-8-DOR', 1600000, NULL, '../assets/images/celulares/04-samsung-galaxy-a55-5g-dorado.jpg', 3);

-- 5. Apple iPhone 15
INSERT INTO productos (id_marca, id_etiqueta, id_categoria, nombre, modelo, sku, camara, os, pantalla, producto_url)
VALUES (
    (SELECT id_marca FROM marcas WHERE nombre = 'Apple'),
    (SELECT id_etiqueta FROM etiquetas WHERE nombre = 'En oferta'),
    (SELECT id_categoria FROM categorias WHERE nombre = 'Celulares'),
    'Apple iPhone 15', 'iPhone 15', 'A3090', 48, 'iOS', '6,1″ OLED',
    '../assets/images/celulares/05-apple-iphone-15.jpg'
);

INSERT INTO producto_variantes (id_producto, id_color, almacenamiento, ram, sku_variante, precio, precio_anterior, imagen_url, stock) VALUES
((SELECT id_producto FROM productos WHERE sku = 'A3090'), (SELECT id_color FROM colores WHERE nombre = 'Rosado'),  128, 6, 'A3090-128-6-ROS', 3600000, 4000000, '../assets/images/celulares/05-apple-iphone-15.jpg', 3),
((SELECT id_producto FROM productos WHERE sku = 'A3090'), (SELECT id_color FROM colores WHERE nombre = 'Celeste'), 128, 6, 'A3090-128-6-CEL', 3600000, 4000000, '../assets/images/celulares/05-apple-iphone-15-celeste.jpg', 3),
((SELECT id_producto FROM productos WHERE sku = 'A3090'), (SELECT id_color FROM colores WHERE nombre = 'Verde'),   128, 6, 'A3090-128-6-VER', 3600000, 4000000, '../assets/images/celulares/05-apple-iphone-15-verde.jpg', 3),
((SELECT id_producto FROM productos WHERE sku = 'A3090'), (SELECT id_color FROM colores WHERE nombre = 'Dorado'),  128, 6, 'A3090-128-6-DOR', 3600000, 4000000, '../assets/images/celulares/05-apple-iphone-15-dorado.jpg', 3),
((SELECT id_producto FROM productos WHERE sku = 'A3090'), (SELECT id_color FROM colores WHERE nombre = 'Negro'),   128, 6, 'A3090-128-6-NEG', 3600000, 4000000, '../assets/images/celulares/05-apple-iphone-15-negro.jpg', 3);

-- 6. Xiaomi Redmi Note 13 Pro 5G [MULTI-COMBINACIÓN: 256GB/8GB y 512GB/12GB]
INSERT INTO productos (id_marca, id_etiqueta, id_categoria, nombre, modelo, sku, camara, os, pantalla, producto_url)
VALUES (
    (SELECT id_marca FROM marcas WHERE nombre = 'Xiaomi'),
    (SELECT id_etiqueta FROM etiquetas WHERE nombre = 'En oferta'),
    (SELECT id_categoria FROM categorias WHERE nombre = 'Celulares'),
    'Xiaomi Redmi Note 13 Pro 5G', 'Redmi Note 13 Pro 5G', '2312DRA50G', 200, 'Android', '6,67″ AMOLED',
    '../assets/images/celulares/06-xiaomi-redmi-note-13-pro-5g.jpg'
);

INSERT INTO producto_variantes (id_producto, id_color, almacenamiento, ram, sku_variante, precio, precio_anterior, imagen_url, stock) VALUES
((SELECT id_producto FROM productos WHERE sku = '2312DRA50G'), (SELECT id_color FROM colores WHERE nombre = 'Morado'),  256,  8, '2312DRA50G-256-8-MOR',  1350000, 1500000, '../assets/images/celulares/06-xiaomi-redmi-note-13-pro-5g.jpg', 5),
((SELECT id_producto FROM productos WHERE sku = '2312DRA50G'), (SELECT id_color FROM colores WHERE nombre = 'Negro'),   256,  8, '2312DRA50G-256-8-NEG',  1350000, 1500000, '../assets/images/celulares/06-xiaomi-redmi-note-13-pro-5g-negro.jpg', 5),
((SELECT id_producto FROM productos WHERE sku = '2312DRA50G'), (SELECT id_color FROM colores WHERE nombre = 'Celeste'), 256,  8, '2312DRA50G-256-8-CEL',  1350000, 1500000, '../assets/images/celulares/06-xiaomi-redmi-note-13-pro-5g-celeste.jpg', 5),
((SELECT id_producto FROM productos WHERE sku = '2312DRA50G'), (SELECT id_color FROM colores WHERE nombre = 'Negro'),   512, 12, '2312DRA50G-512-12-NEG', 1650000, 1800000, '../assets/images/celulares/06-xiaomi-redmi-note-13-pro-5g-negro.jpg', 4),
((SELECT id_producto FROM productos WHERE sku = '2312DRA50G'), (SELECT id_color FROM colores WHERE nombre = 'Morado'),  512, 12, '2312DRA50G-512-12-MOR', 1650000, 1800000, '../assets/images/celulares/06-xiaomi-redmi-note-13-pro-5g.jpg', 3);

-- 7. Xiaomi 14
INSERT INTO productos (id_marca, id_etiqueta, id_categoria, nombre, modelo, sku, camara, os, pantalla, producto_url)
VALUES (
    (SELECT id_marca FROM marcas WHERE nombre = 'Xiaomi'),
    (SELECT id_etiqueta FROM etiquetas WHERE nombre = 'Nuevo'),
    (SELECT id_categoria FROM categorias WHERE nombre = 'Celulares'),
    'Xiaomi 14', 'Xiaomi 14', '23127PN0CG', 50, 'Android', '6,36″ AMOLED',
    '../assets/images/celulares/07-xiaomi-xiaomi-14.jpg'
);

INSERT INTO producto_variantes (id_producto, id_color, almacenamiento, ram, sku_variante, precio, precio_anterior, imagen_url, stock) VALUES
((SELECT id_producto FROM productos WHERE sku = '23127PN0CG'), (SELECT id_color FROM colores WHERE nombre = 'Blanco'), 512, 12, '23127PN0CG-512-12-BLA', 3300000, NULL, '../assets/images/celulares/07-xiaomi-xiaomi-14.jpg', 5),
((SELECT id_producto FROM productos WHERE sku = '23127PN0CG'), (SELECT id_color FROM colores WHERE nombre = 'Negro'),  512, 12, '23127PN0CG-512-12-NEG', 3300000, NULL, '../assets/images/celulares/07-xiaomi-xiaomi-14-negro.jpg', 5),
((SELECT id_producto FROM productos WHERE sku = '23127PN0CG'), (SELECT id_color FROM colores WHERE nombre = 'Verde'),  512, 12, '23127PN0CG-512-12-VER', 3300000, NULL, '../assets/images/celulares/07-xiaomi-xiaomi-14-verde.jpg', 5);

-- 8. Motorola Edge 40 Neo
INSERT INTO productos (id_marca, id_etiqueta, id_categoria, nombre, modelo, sku, camara, os, pantalla, producto_url)
VALUES (
    (SELECT id_marca FROM marcas WHERE nombre = 'Motorola'),
    (SELECT id_etiqueta FROM etiquetas WHERE nombre = 'En oferta'),
    (SELECT id_categoria FROM categorias WHERE nombre = 'Celulares'),
    'Motorola Edge 40 Neo', 'Edge 40 Neo', 'XT2307-1', 50, 'Android', '6,55″ pOLED',
    '../assets/images/celulares/08-motorola-edge-40-neo.jpg'
);

INSERT INTO producto_variantes (id_producto, id_color, almacenamiento, ram, sku_variante, precio, precio_anterior, imagen_url, stock) VALUES
((SELECT id_producto FROM productos WHERE sku = 'XT2307-1'), (SELECT id_color FROM colores WHERE nombre = 'Azul'),    256, 8, 'XT2307-1-256-8-AZU', 1500000, 1875000, '../assets/images/celulares/08-motorola-edge-40-neo.jpg', 4),
((SELECT id_producto FROM productos WHERE sku = 'XT2307-1'), (SELECT id_color FROM colores WHERE nombre = 'Negro'),   256, 8, 'XT2307-1-256-8-NEG', 1500000, 1875000, '../assets/images/celulares/08-motorola-edge-40-neo-negro.jpg', 4),
((SELECT id_producto FROM productos WHERE sku = 'XT2307-1'), (SELECT id_color FROM colores WHERE nombre = 'Celeste'), 256, 8, 'XT2307-1-256-8-CEL', 1500000, 1875000, '../assets/images/celulares/08-motorola-edge-40-neo-celeste.jpg', 4),
((SELECT id_producto FROM productos WHERE sku = 'XT2307-1'), (SELECT id_color FROM colores WHERE nombre = 'Rosado'),  256, 8, 'XT2307-1-256-8-ROS', 1500000, 1875000, '../assets/images/celulares/08-motorola-edge-40-neo-rosado.jpg', 3);

-- 9. Motorola Moto G84 5G
INSERT INTO productos (id_marca, id_etiqueta, id_categoria, nombre, modelo, sku, camara, os, pantalla, producto_url)
VALUES (
    (SELECT id_marca FROM marcas WHERE nombre = 'Motorola'),
    NULL,
    (SELECT id_categoria FROM categorias WHERE nombre = 'Celulares'),
    'Motorola Moto G84 5G', 'Moto G84 5G', 'XT2347-2', 50, 'Android', '6,5″ pOLED',
    '../assets/images/celulares/09-motorola-moto-g84-5g.jpg'
);

INSERT INTO producto_variantes (id_producto, id_color, almacenamiento, ram, sku_variante, precio, precio_anterior, imagen_url, stock) VALUES
((SELECT id_producto FROM productos WHERE sku = 'XT2347-2'), (SELECT id_color FROM colores WHERE nombre = 'Rojo'),    256, 8, 'XT2347-2-256-8-ROJ', 1000000, NULL, '../assets/images/celulares/09-motorola-moto-g84-5g.jpg', 5),
((SELECT id_producto FROM productos WHERE sku = 'XT2347-2'), (SELECT id_color FROM colores WHERE nombre = 'Celeste'), 256, 8, 'XT2347-2-256-8-CEL', 1000000, NULL, '../assets/images/celulares/09-motorola-moto-g84-5g-celeste.jpg', 5),
((SELECT id_producto FROM productos WHERE sku = 'XT2347-2'), (SELECT id_color FROM colores WHERE nombre = 'Grafito'), 256, 8, 'XT2347-2-256-8-GRA', 1000000, NULL, '../assets/images/celulares/09-motorola-moto-g84-5g-grafito.jpg', 5);

-- 10. Huawei Pura 70 Pro
INSERT INTO productos (id_marca, id_etiqueta, id_categoria, nombre, modelo, sku, camara, os, pantalla, producto_url)
VALUES (
    (SELECT id_marca FROM marcas WHERE nombre = 'Huawei'),
    (SELECT id_etiqueta FROM etiquetas WHERE nombre = 'Nuevo'),
    (SELECT id_categoria FROM categorias WHERE nombre = 'Celulares'),
    'Huawei Pura 70 Pro', 'Pura 70 Pro', 'HBN-LX9', 50, 'HarmonyOS', '6,8″ LTPO OLED',
    '../assets/images/celulares/10-huawei-pura-70-pro.jpg'
);

INSERT INTO producto_variantes (id_producto, id_color, almacenamiento, ram, sku_variante, precio, precio_anterior, imagen_url, stock) VALUES
((SELECT id_producto FROM productos WHERE sku = 'HBN-LX9'), (SELECT id_color FROM colores WHERE nombre = 'Morado'), 512, 12, 'HBN-LX9-512-12-MOR', 4200000, NULL, '../assets/images/celulares/10-huawei-pura-70-pro.jpg', 5),
((SELECT id_producto FROM productos WHERE sku = 'HBN-LX9'), (SELECT id_color FROM colores WHERE nombre = 'Blanco'), 512, 12, 'HBN-LX9-512-12-BLA', 4200000, NULL, '../assets/images/celulares/10-huawei-pura-70-pro-blanco.jpg', 5),
((SELECT id_producto FROM productos WHERE sku = 'HBN-LX9'), (SELECT id_color FROM colores WHERE nombre = 'Negro'),  512, 12, 'HBN-LX9-512-12-NEG', 4200000, NULL, '../assets/images/celulares/10-huawei-pura-70-pro-negro.jpg', 5);

-- 11. Tecno Camon 30 Pro 5G
INSERT INTO productos (id_marca, id_etiqueta, id_categoria, nombre, modelo, sku, camara, os, pantalla, producto_url)
VALUES (
    (SELECT id_marca FROM marcas WHERE nombre = 'Tecno'),
    (SELECT id_etiqueta FROM etiquetas WHERE nombre = 'En oferta'),
    (SELECT id_categoria FROM categorias WHERE nombre = 'Celulares'),
    'Tecno Camon 30 Pro 5G', 'Camon 30 Pro 5G', 'CL8', 50, 'Android', '6,78″ AMOLED',
    '../assets/images/celulares/11-tecno-camon-30-pro-5g.jpg'
);

INSERT INTO producto_variantes (id_producto, id_color, almacenamiento, ram, sku_variante, precio, precio_anterior, imagen_url, stock) VALUES
((SELECT id_producto FROM productos WHERE sku = 'CL8'), (SELECT id_color FROM colores WHERE nombre = 'Verde'), 256, 12, 'CL8-256-12-VER', 1400000, 1750000, '../assets/images/celulares/11-tecno-camon-30-pro-5g.jpg', 5),
((SELECT id_producto FROM productos WHERE sku = 'CL8'), (SELECT id_color FROM colores WHERE nombre = 'Plata'), 256, 12, 'CL8-256-12-PLA', 1400000, 1750000, '../assets/images/celulares/11-tecno-camon-30-pro-5g-plata.jpg', 5),
((SELECT id_producto FROM productos WHERE sku = 'CL8'), (SELECT id_color FROM colores WHERE nombre = 'Negro'), 256, 12, 'CL8-256-12-NEG', 1400000, 1750000, '../assets/images/celulares/11-tecno-camon-30-pro-5g-negro.jpg', 5);

-- 12. Tecno Spark 20 Pro
INSERT INTO productos (id_marca, id_etiqueta, id_categoria, nombre, modelo, sku, camara, os, pantalla, producto_url)
VALUES (
    (SELECT id_marca FROM marcas WHERE nombre = 'Tecno'),
    NULL,
    (SELECT id_categoria FROM categorias WHERE nombre = 'Celulares'),
    'Tecno Spark 20 Pro', 'Spark 20 Pro', 'KJ6', 108, 'Android', '6,78″ LCD',
    '../assets/images/celulares/12-tecno-spark-20-pro.jpg'
);

INSERT INTO producto_variantes (id_producto, id_color, almacenamiento, ram, sku_variante, precio, precio_anterior, imagen_url, stock) VALUES
((SELECT id_producto FROM productos WHERE sku = 'KJ6'), (SELECT id_color FROM colores WHERE nombre = 'Negro'),  256, 8, 'KJ6-256-8-NEG', 800000, NULL, '../assets/images/celulares/12-tecno-spark-20-pro.jpg', 4),
((SELECT id_producto FROM productos WHERE sku = 'KJ6'), (SELECT id_color FROM colores WHERE nombre = 'Blanco'), 256, 8, 'KJ6-256-8-BLA', 800000, NULL, '../assets/images/celulares/12-tecno-spark-20-pro-blanco.jpg', 4),
((SELECT id_producto FROM productos WHERE sku = 'KJ6'), (SELECT id_color FROM colores WHERE nombre = 'Dorado'), 256, 8, 'KJ6-256-8-DOR', 800000, NULL, '../assets/images/celulares/12-tecno-spark-20-pro-dorado.jpg', 4),
((SELECT id_producto FROM productos WHERE sku = 'KJ6'), (SELECT id_color FROM colores WHERE nombre = 'Verde'),  256, 8, 'KJ6-256-8-VER', 800000, NULL, '../assets/images/celulares/12-tecno-spark-20-pro-verde.jpg', 3);

-- 13. Oppo Reno11 5G
INSERT INTO productos (id_marca, id_etiqueta, id_categoria, nombre, modelo, sku, camara, os, pantalla, producto_url)
VALUES (
    (SELECT id_marca FROM marcas WHERE nombre = 'Oppo'),
    (SELECT id_etiqueta FROM etiquetas WHERE nombre = 'En oferta'),
    (SELECT id_categoria FROM categorias WHERE nombre = 'Celulares'),
    'Oppo Reno11 5G', 'Reno11 5G', 'CPH2599', 50, 'Android', '6,7″ AMOLED',
    '../assets/images/celulares/13-oppo-reno11-5g.jpg'
);

INSERT INTO producto_variantes (id_producto, id_color, almacenamiento, ram, sku_variante, precio, precio_anterior, imagen_url, stock) VALUES
((SELECT id_producto FROM productos WHERE sku = 'CPH2599'), (SELECT id_color FROM colores WHERE nombre = 'Verde'), 256, 8, 'CPH2599-256-8-VER', 1900000, 2000000, '../assets/images/celulares/13-oppo-reno11-5g.jpg', 8),
((SELECT id_producto FROM productos WHERE sku = 'CPH2599'), (SELECT id_color FROM colores WHERE nombre = 'Gris'),  256, 8, 'CPH2599-256-8-GRI', 1900000, 2000000, '../assets/images/celulares/13-oppo-reno11-5g-gris.jpg', 7);

-- 14. Oppo A78
INSERT INTO productos (id_marca, id_etiqueta, id_categoria, nombre, modelo, sku, camara, os, pantalla, producto_url)
VALUES (
    (SELECT id_marca FROM marcas WHERE nombre = 'Oppo'),
    NULL,
    (SELECT id_categoria FROM categorias WHERE nombre = 'Celulares'),
    'Oppo A78', 'A78', 'CPH2565', 50, 'Android', '6,43″ AMOLED',
    '../assets/images/celulares/14-oppo-a78.jpg'
);

INSERT INTO producto_variantes (id_producto, id_color, almacenamiento, ram, sku_variante, precio, precio_anterior, imagen_url, stock) VALUES
((SELECT id_producto FROM productos WHERE sku = 'CPH2565'), (SELECT id_color FROM colores WHERE nombre = 'Verde'),  128, 8, 'CPH2565-128-8-VER', 700000, NULL, '../assets/images/celulares/14-oppo-a78.jpg', 5),
((SELECT id_producto FROM productos WHERE sku = 'CPH2565'), (SELECT id_color FROM colores WHERE nombre = 'Negro'),  128, 8, 'CPH2565-128-8-NEG', 700000, NULL, '../assets/images/celulares/14-oppo-a78-negro.jpg', 5),
((SELECT id_producto FROM productos WHERE sku = 'CPH2565'), (SELECT id_color FROM colores WHERE nombre = 'Morado'), 128, 8, 'CPH2565-128-8-MOR', 700000, NULL, '../assets/images/celulares/14-oppo-a78-morado.jpg', 5);

-- 15. Infinix GT 20 Pro
INSERT INTO productos (id_marca, id_etiqueta, id_categoria, nombre, modelo, sku, camara, os, pantalla, producto_url)
VALUES (
    (SELECT id_marca FROM marcas WHERE nombre = 'Infinix'),
    (SELECT id_etiqueta FROM etiquetas WHERE nombre = 'En oferta'),
    (SELECT id_categoria FROM categorias WHERE nombre = 'Celulares'),
    'Infinix GT 20 Pro', 'GT 20 Pro', 'X6871', 108, 'Android', '6,78″ AMOLED',
    '../assets/images/celulares/15-infinix-gt-20-pro.jpg'
);

INSERT INTO producto_variantes (id_producto, id_color, almacenamiento, ram, sku_variante, precio, precio_anterior, imagen_url, stock) VALUES
((SELECT id_producto FROM productos WHERE sku = 'X6871'), (SELECT id_color FROM colores WHERE nombre = 'Plata'),   256, 12, 'X6871-256-12-PLA', 1000000, 1250000, '../assets/images/celulares/15-infinix-gt-20-pro-plata.jpg', 8),
((SELECT id_producto FROM productos WHERE sku = 'X6871'), (SELECT id_color FROM colores WHERE nombre = 'Grafito'), 256, 12, 'X6871-256-12-GRA', 1000000, 1250000, '../assets/images/celulares/15-infinix-gt-20-pro-grafito.jpg', 7);

-- 16. Nubia Red Magic 9 Pro [MULTI-COMBINACIÓN: 256GB/12GB, 512GB/12GB y 512GB/16GB]
INSERT INTO productos (id_marca, id_etiqueta, id_categoria, nombre, modelo, sku, camara, os, pantalla, producto_url)
VALUES (
    (SELECT id_marca FROM marcas WHERE nombre = 'Nubia'),
    (SELECT id_etiqueta FROM etiquetas WHERE nombre = 'Nuevo'),
    (SELECT id_categoria FROM categorias WHERE nombre = 'Celulares'),
    'Nubia Red Magic 9 Pro', 'Red Magic 9 Pro', 'NX769J', 50, 'Android', '6,8″ AMOLED',
    '../assets/images/celulares/16-nubia-red-magic-9-pro.jpg'
);

INSERT INTO producto_variantes (id_producto, id_color, almacenamiento, ram, sku_variante, precio, precio_anterior, imagen_url, stock) VALUES
-- 256 GB / 12 GB RAM
((SELECT id_producto FROM productos WHERE sku = 'NX769J'), (SELECT id_color FROM colores WHERE nombre = 'Negro'),   256, 12, 'NX769J-256-12-NEG', 3100000, NULL, '../assets/images/celulares/16-nubia-red-magic-9-pro-negro.jpg', 4),
((SELECT id_producto FROM productos WHERE sku = 'NX769J'), (SELECT id_color FROM colores WHERE nombre = 'Grafito'), 256, 12, 'NX769J-256-12-GRA', 3100000, NULL, '../assets/images/celulares/16-nubia-red-magic-9-pro.jpg', 3),
-- 512 GB / 12 GB RAM (mismo almacenamiento con 2 RAMs distintas para probar cascada)
((SELECT id_producto FROM productos WHERE sku = 'NX769J'), (SELECT id_color FROM colores WHERE nombre = 'Plata'),   512, 12, 'NX769J-512-12-PLA', 3350000, NULL, '../assets/images/celulares/16-nubia-red-magic-9-pro-plata.jpg', 2),
-- 512 GB / 16 GB RAM
((SELECT id_producto FROM productos WHERE sku = 'NX769J'), (SELECT id_color FROM colores WHERE nombre = 'Grafito'), 512, 16, 'NX769J-512-16-GRA', 3600000, NULL, '../assets/images/celulares/16-nubia-red-magic-9-pro.jpg', 5),
((SELECT id_producto FROM productos WHERE sku = 'NX769J'), (SELECT id_color FROM colores WHERE nombre = 'Negro'),   512, 16, 'NX769J-512-16-NEG', 3600000, NULL, '../assets/images/celulares/16-nubia-red-magic-9-pro-negro.jpg', 5),
((SELECT id_producto FROM productos WHERE sku = 'NX769J'), (SELECT id_color FROM colores WHERE nombre = 'Plata'),   512, 16, 'NX769J-512-16-PLA', 3600000, NULL, '../assets/images/celulares/16-nubia-red-magic-9-pro-plata.jpg', 5);
```

---

### 1.6 Diagrama ER Actualizado (Mermaid)

```mermaid
erDiagram
    roles ||--o{ usuarios : "asigna"
    usuarios ||--o{ carritos : "tiene"
    usuarios ||--o{ pedidos : "realiza"
    usuarios ||--o{ resenas : "escribe"

    marcas ||--o{ productos : "agrupa"
    categorias ||--o{ productos : "clasifica"
    etiquetas |o--o{ productos : "etiqueta"

    productos ||--o{ producto_variantes : "tiene variantes"
    colores ||--o{ producto_variantes : "define color"
    productos ||--o{ resenas : "recibe"

    carritos ||--o{ items_carritos : "contiene"
    producto_variantes ||--o{ items_carritos : "agregada en"

    pedidos ||--o{ items_pedidos : "detalla"
    producto_variantes ||--o{ items_pedidos : "vendida en"

    productos {
        bigint id_producto PK
        bigint id_marca FK
        bigint id_categoria FK
        bigint id_etiqueta FK
        varchar nombre
        varchar modelo
        varchar sku UK
        numeric camara
        varchar os
        varchar pantalla
        bigint stock_total "Trigger SUM variantes"
        boolean estado
    }

    producto_variantes {
        bigint id_producto_variante PK
        bigint id_producto FK
        bigint id_color FK
        integer almacenamiento "GB > 0"
        integer ram "GB > 0"
        varchar sku_variante UK
        numeric precio
        numeric precio_anterior
        numeric descuento "GENERATED STORED"
        text imagen_url
        integer stock
        boolean estado
    }

    carritos {
        bigint id_carrito PK
        bigint id_usuario FK "XOR token_invitado"
        uuid token_invitado UK "XOR id_usuario"
        varchar estado
    }

    items_carritos {
        bigint id_item_carrito PK
        bigint id_carrito FK
        bigint producto_variante_id FK
        integer cantidad
        numeric precio_unitario
    }

    pedidos {
        bigint id_pedido PK
        varchar numero_pedido UK
        bigint id_usuario FK
        varchar estado
        numeric subtotal
        numeric total
        varchar direccion_envio
        varchar ciudad
    }

    items_pedidos {
        bigint id_item_pedido PK
        bigint id_pedido FK
        bigint producto_variante_id FK
        varchar nombre_producto "snapshot"
        varchar color "snapshot"
        integer almacenamiento "snapshot"
        integer ram "snapshot"
        integer cantidad
        numeric precio_unitario "snapshot"
        numeric subtotal "GENERATED"
    }

    resenas {
        bigint id_resena PK
        bigint id_usuario FK
        bigint id_producto FK
        numeric puntuacion "1 a 5"
        text comentario
        varchar estado
        timestamptz creado_en
    }

    mensajes_contacto {
        bigint id_mensaje PK
        varchar nombre
        varchar correo
        varchar motivo
        varchar mensaje "max 500"
        boolean leido
    }
```

---

## 2. Arquitectura y Encarpetado Spring Boot

### 2.1 Convención de paquete base
Spring Initializr generó `com.tcnocenter.tcnocenter_backend` (reemplazando el guion `-` del artifact `tcnocenter-backend` por `_`, ya que Java no permite guiones en paquetes) con la clase `TcnocenterBackendApplication`. Según lo que decidiste, **mantenemos `com.tcnocenter.tcnocenter_backend`** para no mover archivos ni romper el escaneo automático de Spring.

### 2.2 Árbol de carpetas

```text
tcnocenter-backend/
├─ pom.xml
├─ .env.example
└─ src/
   ├─ main/
   │  ├─ java/com/tcnocenter/tcnocenter_backend/
   │  │  ├─ TcnocenterBackendApplication.java
   │  │  ├─ config/
   │  │  │  ├─ CorsConfig.java
   │  │  │  └─ OpenApiConfig.java
   │  │  ├─ controller/
   │  │  │  ├─ ProductoController.java
   │  │  │  ├─ MaestroController.java          (marcas, categorías, colores, etiquetas)
   │  │  │  ├─ CarritoController.java
   │  │  │  ├─ PedidoController.java
   │  │  │  ├─ ResenaController.java
   │  │  │  ├─ ContactoController.java
   │  │  │  └─ admin/
   │  │  │     ├─ AdminProductoController.java
   │  │  │     └─ AdminPedidoController.java
   │  │  ├─ service/
   │  │  │  ├─ ProductoService.java
   │  │  │  ├─ CarritoService.java
   │  │  │  ├─ PedidoService.java
   │  │  │  └─ impl/
   │  │  │     ├─ ProductoServiceImpl.java
   │  │  │     ├─ CarritoServiceImpl.java
   │  │  │     └─ PedidoServiceImpl.java
   │  │  ├─ repository/
   │  │  │  ├─ ProductoRepository.java
   │  │  │  ├─ ProductoVarianteRepository.java
   │  │  │  ├─ ProductoSpecifications.java
   │  │  │  ├─ MarcaRepository.java
   │  │  │  ├─ CategoriaRepository.java
   │  │  │  ├─ ColorRepository.java
   │  │  │  ├─ EtiquetaRepository.java
   │  │  │  ├─ CarritoRepository.java
   │  │  │  ├─ PedidoRepository.java
   │  │  │  └─ ResenaRepository.java
   │  │  ├─ model/
   │  │  │  ├─ entity/
   │  │  │  │  ├─ Marca.java
   │  │  │  │  ├─ Categoria.java
   │  │  │  │  ├─ Color.java
   │  │  │  │  ├─ Etiqueta.java
   │  │  │  │  ├─ Producto.java
   │  │  │  │  ├─ ProductoVariante.java
   │  │  │  │  ├─ Carrito.java
   │  │  │  │  ├─ ItemCarrito.java
   │  │  │  │  ├─ Pedido.java
   │  │  │  │  ├─ ItemPedido.java
   │  │  │  │  └─ Resena.java
   │  │  │  └─ enums/
   │  │  │     ├─ EstadoStock.java
   │  │  │     ├─ EstadoCarrito.java
   │  │  │     ├─ EstadoPedido.java
   │  │  │     └─ EstadoResena.java
   │  │  ├─ dto/
   │  │  │  ├─ request/
   │  │  │  │  ├─ ProductoFiltroRequest.java
   │  │  │  │  ├─ ProductoRequest.java
   │  │  │  │  ├─ VarianteRequest.java
   │  │  │  │  ├─ CarritoItemRequest.java
   │  │  │  │  └─ CheckoutRequest.java
   │  │  │  └─ response/
   │  │  │     ├─ ApiError.java
   │  │  │     ├─ PageResponse.java
   │  │  │     ├─ ColorResponse.java
   │  │  │     ├─ ProductoResumenResponse.java
   │  │  │     ├─ ProductoDetalleResponse.java
   │  │  │     ├─ OpcionesVarianteResponse.java
   │  │  │     └─ VarianteResponse.java
   │  │  ├─ mapper/
   │  │  │  └─ ProductoMapper.java
   │  │  └─ exception/
   │  │     ├─ RecursoNoEncontradoException.java
   │  │     ├─ ReglaNegocioException.java
   │  │     ├─ StockInsuficienteException.java
   │  │     └─ GlobalExceptionHandler.java
   │  └─ resources/
   │     ├─ application.yml
   │     └─ db/migration/
   │        ├─ V1__init_schema.sql
   │        └─ V2__seed_data.sql
   └─ test/java/com/tcnocenter/tcnocenter_backend/
      └─ TcnocenterBackendApplicationTests.java
```

> **Tip para el equipo:** En lugar de introducir MapStruct desde el día 1 (que a veces da problemas de compilación con Lombok y los procesadores de anotaciones), `ProductoMapper` se escribe como un `@Component` Java normal. Es 100% explícito, fácil de depurar paso a paso y cero configuración extra.

### 2.3 `pom.xml` completo (partiendo de tus dependencias actuales)

Partimos de tus dependencias exactas de Spring Initializr (Boot 4.2.0, `spring-boot-starter-webmvc`, `springdoc 3.2.1`, `devtools`, `postgresql`) y agregamos solo las necesarias para **Fase 1 (Base de datos + Validación + Migraciones)**:

- `spring-boot-starter-data-jpa`: Hibernate + repositorios Spring Data.
- `spring-boot-starter-validation`: anotaciones `@Valid`, `@NotBlank`, `@Positive`.
- `spring-boot-starter-flyway` + `flyway-database-postgresql`: ejecuta `V1` y `V2` automáticamente al arrancar.
- *(Fase 2 — Auth)*: cuando implementemos login/admin se agregarán `spring-boot-starter-security` y `jjwt`. Dejarlo para Fase 2 permite probar todos los endpoints en Swagger sin bloqueos 401 mientras construyes el catálogo.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
    <modelVersion>4.0.0</modelVersion>

    <parent>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-starter-parent</artifactId>
        <version>4.2.0</version>
        <relativePath/>
    </parent>

    <groupId>com.tcnocenter</groupId>
    <artifactId>tcnocenter-backend</artifactId>
    <version>0.0.1-SNAPSHOT</version>
    <name>tcnocenter-backend</name>
    <description>API REST de Tcnocenter - E-commerce de smartphones</description>

    <properties>
        <java.version>21</java.version>
        <springdoc.version>3.2.1</springdoc.version>
    </properties>

    <dependencies>
        <!-- ===== BASE INICIAL (Spring Initializr) ===== -->
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-webmvc</artifactId>
        </dependency>
        <dependency>
            <groupId>org.springdoc</groupId>
            <artifactId>springdoc-openapi-starter-webmvc-ui</artifactId>
            <version>${springdoc.version}</version>
        </dependency>
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-devtools</artifactId>
            <scope>runtime</scope>
            <optional>true</optional>
        </dependency>
        <dependency>
            <groupId>org.postgresql</groupId>
            <artifactId>postgresql</artifactId>
            <scope>runtime</scope>
        </dependency>

        <!-- ===== AGREGADAS PARA FASE 1 (JPA + Validación + Flyway) ===== -->
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-data-jpa</artifactId>
        </dependency>
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-validation</artifactId>
        </dependency>
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-flyway</artifactId>
        </dependency>
        <dependency>
            <groupId>org.flywaydb</groupId>
            <artifactId>flyway-database-postgresql</artifactId>
        </dependency>

        <!-- ===== PRUEBAS ===== -->
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-webmvc-test</artifactId>
            <scope>test</scope>
        </dependency>
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-data-jpa-test</artifactId>
            <scope>test</scope>
        </dependency>
    </dependencies>

    <build>
        <plugins>
            <plugin>
                <groupId>org.springframework.boot</groupId>
                <artifactId>spring-boot-maven-plugin</artifactId>
            </plugin>
        </plugins>
    </build>
</project>
```

---

## 3. Diseño de Endpoints REST (Enfoque MercadoLibre)

Prefijo común: `/api/v1`. Todos los listados usan `page` (base 0), `size` (por defecto 16) y `sort`.

### 3.1 Catálogo, Maestros y Variantes

| Método | Ruta | Acceso | Parámetros / Cuerpo | Respuesta | Uso en Frontend |
|---|---|---|---|---|---|
| `GET` | `/api/v1/productos` | Público | Query: `q`, `marca[]`, `categoria`, `precioMin`, `precioMax`, `almacenamiento[]`, `ram[]`, `color[]`, `etiqueta[]`, `soloOfertas`, `estadoStock[]`, `page`, `size`, `sort` | `PageResponse<ProductoResumenResponse>` (200) | `catalogo.html`, `index.html` |
| `GET` | `/api/v1/productos/{id}` | Público | Path: `id` | `ProductoDetalleResponse` con `opcionesDisponibles` + `variantes[]` (200) | `producto.html` (selector en cascada) |
| `GET` | `/api/v1/marcas` | Público | — | `List<MarcaResponse>` (200) | Filtros de `catalogo.html` y select de admin |
| `GET` | `/api/v1/categorias` | Público | — | `List<CategoriaResponse>` (200) | Filtros / admin |
| `GET` | `/api/v1/colores` | Público | — | `List<ColorResponse>` con `codigoHex` (200) | Swatches de color |
| `GET` | `/api/v1/etiquetas` | Público | — | `List<EtiquetaResponse>` (200) | Filtros / admin |

**Ejemplo de respuesta de `GET /api/v1/productos/16` (Nubia Red Magic 9 Pro):**

```json
{
  "id": 16,
  "nombre": "Nubia Red Magic 9 Pro",
  "marca": "Nubia",
  "modelo": "Red Magic 9 Pro",
  "categoria": "Celulares",
  "sku": "NX769J",
  "etiqueta": "Nuevo",
  "etiquetaColor": "#43A047",
  "descripcion": null,
  "pantalla": "6,8″ AMOLED",
  "camaraPrincipal": 50.00,
  "os": "Android",
  "imagenPrincipal": "../assets/images/celulares/16-nubia-red-magic-9-pro.jpg",
  "stockTotal": 24,
  "estadoStock": "EN_STOCK",
  "opcionesDisponibles": {
    "almacenamientos": [256, 512],
    "rams": [12, 16],
    "colores": [
      { "idColor": 8,  "nombre": "Grafito", "codigoHex": "#383838" },
      { "idColor": 3,  "nombre": "Negro",   "codigoHex": "#000000" },
      { "idColor": 12, "nombre": "Plata",   "codigoHex": "#C0C0C0" }
    ]
  },
  "variantes": [
    {
      "idVariante": 58,
      "skuVariante": "NX769J-256-12-NEG",
      "almacenamiento": 256,
      "ram": 12,
      "color": { "idColor": 3, "nombre": "Negro", "codigoHex": "#000000" },
      "precio": 3100000.00,
      "precioAnterior": null,
      "descuento": 0.00,
      "stock": 4,
      "disponible": true,
      "imagenUrl": "../assets/images/celulares/16-nubia-red-magic-9-pro-negro.jpg"
    },
    {
      "idVariante": 61,
      "skuVariante": "NX769J-512-16-GRA",
      "almacenamiento": 512,
      "ram": 16,
      "color": { "idColor": 8, "nombre": "Grafito", "codigoHex": "#383838" },
      "precio": 3600000.00,
      "precioAnterior": null,
      "descuento": 0.00,
      "stock": 5,
      "disponible": true,
      "imagenUrl": "../assets/images/celulares/16-nubia-red-magic-9-pro.jpg"
    }
  ]
}
```

### 3.2 Carrito (usuario autenticado o invitado por `token_invitado`)

| Método | Ruta | Acceso | Entrada | Salida |
|---|---|---|---|---|
| `POST` | `/api/v1/carritos` | Público | — | `CarritoResponse` con `tokenInvitado` UUID (201) |
| `GET` | `/api/v1/carritos/actual` | Público / Auth | Header `X-Carrito-Token` (si es invitado) o JWT | `CarritoResponse` (200) |
| `POST` | `/api/v1/carritos/actual/items` | Público / Auth | `{ "productoVarianteId": 58, "cantidad": 1 }` | `CarritoResponse` (200) |
| `PUT` | `/api/v1/carritos/actual/items/{itemId}` | Público / Auth | `{ "cantidad": 2 }` | `CarritoResponse` (200) |
| `DELETE` | `/api/v1/carritos/actual/items/{itemId}` | Público / Auth | — | `CarritoResponse` (200) |
| `POST` | `/api/v1/carritos/fusionar` | `CLIENTE` | Header `X-Carrito-Token` | `CarritoResponse` fusionado (200) |

### 3.3 Checkout / Pedidos, Reseñas, Contacto y Administración

| Método | Ruta | Acceso | Descripción |
|---|---|---|---|
| `POST` | `/api/v1/pedidos` | `CLIENTE` | Convierte el carrito activo en pedido (transaccional + bloqueo de stock + snapshot). Exige cuenta. |
| `GET` | `/api/v1/pedidos` y `/api/v1/pedidos/{id}` | `CLIENTE` | Historial y detalle de mis pedidos. |
| `GET` | `/api/v1/productos/{id}/resenas` | Público | Lista paginada de reseñas con estado `publicada`. |
| `POST` | `/api/v1/productos/{id}/resenas` | `CLIENTE` | Crea reseña (`pendiente`, única por usuario y producto). |
| `POST` | `/api/v1/contacto` | Público | Guarda mensaje en `mensajes_contacto` (máx. 500 caracteres). |
| `GET` | `/api/v1/admin/productos` | `ADMIN` | Listado admin (incluye inactivos/borradores). |
| `POST` | `/api/v1/admin/productos` | `ADMIN` | Crea producto + sus `variantes[]`. |
| `PUT` | `/api/v1/admin/productos/{id}` | `ADMIN` | Actualiza producto y sus variantes. |
| `PATCH` | `/api/v1/admin/productos/{id}/estado` | `ADMIN` | Publicar / pasar a borrador (`{ "activo": true }`). |
| `DELETE` | `/api/v1/admin/productos/{id}` | `ADMIN` | Elimina si no tiene historial; si tiene pedidos/reseñas, desactiva (`estado = false`). |
| `GET` / `PATCH` | `/api/v1/admin/pedidos` y `/{id}/estado` | `ADMIN` | Gestión de pedidos del dashboard y cambio de estado. |

---

## 4. Código Base del Módulo Producto y Variantes

Código pensado para ser claro y directo: **sin Lombok obligatorio** en este ejemplo (puedes agregarlo después si quieres ahorrar getters/setters) y usando `record` de Java 21 para los DTOs.

### 4.1 Enum `EstadoStock`

```java
package com.tcnocenter.tcnocenter_backend.model.enums;

/**
 * Estado derivado del stock total del producto.
 * Regla unificada: 0 = AGOTADO, 1..10 = STOCK_BAJO, >10 = EN_STOCK.
 */
public enum EstadoStock {
    EN_STOCK,
    STOCK_BAJO,
    AGOTADO;

    public static EstadoStock calcular(Long stockTotal, int umbralBajo) {
        if (stockTotal == null || stockTotal <= 0) {
            return AGOTADO;
        }
        if (stockTotal <= umbralBajo) {
            return STOCK_BAJO;
        }
        return EN_STOCK;
    }
}
```

### 4.2 Entidad `Producto`

```java
package com.tcnocenter.tcnocenter_backend.model.entity;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "productos")
public class Producto {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id_producto")
    private Long id;

    // Relaciones ManyToOne en LAZY para no traer tablas innecesarias en cada consulta
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "id_marca", nullable = false)
    private Marca marca;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "id_etiqueta")
    private Etiqueta etiqueta;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "id_categoria", nullable = false)
    private Categoria categoria;

    @Column(nullable = false, length = 255)
    private String nombre;

    @Column(nullable = false, length = 160)
    private String modelo;

    @Column(length = 100, unique = true)
    private String sku;

    @Column(columnDefinition = "TEXT")
    private String descripcion;

    @Column(precision = 7, scale = 2)
    private BigDecimal camara;

    @Column(length = 80)
    private String os;

    @Column(length = 100)
    private String pantalla;

    @Column(name = "producto_url", columnDefinition = "TEXT")
    private String productoUrl;

    @Column(nullable = false)
    private Boolean estado = true;

    /**
     * Campo mantenido automáticamente por el trigger de PostgreSQL
     * (producto_variantes_actualizar_stock_total). Solo lectura desde Java.
     */
    @Column(name = "stock_total", insertable = false, updatable = false)
    private Long stockTotal;

    @Column(name = "creado_en", insertable = false, updatable = false)
    private OffsetDateTime creadoEn;

    @Column(name = "actualizado_en", insertable = false, updatable = false)
    private OffsetDateTime actualizadoEn;

    // Un producto tiene múltiples variantes (almacenamiento + ram + color)
    @OneToMany(mappedBy = "producto", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<ProductoVariante> variantes = new ArrayList<>();

    public Producto() {}

    // Método helper para mantener sincronizados ambos lados de la relación
    public void agregarVariante(ProductoVariante variante) {
        variantes.add(variante);
        variante.setProducto(this);
    }

    // Getters y Setters
    public Long getId() { return id; }
    public Marca getMarca() { return marca; }
    public void setMarca(Marca marca) { this.marca = marca; }
    public Etiqueta getEtiqueta() { return etiqueta; }
    public void setEtiqueta(Etiqueta etiqueta) { this.etiqueta = etiqueta; }
    public Categoria getCategoria() { return categoria; }
    public void setCategoria(Categoria categoria) { this.categoria = categoria; }
    public String getNombre() { return nombre; }
    public void setNombre(String nombre) { this.nombre = nombre; }
    public String getModelo() { return modelo; }
    public void setModelo(String modelo) { this.modelo = modelo; }
    public String getSku() { return sku; }
    public void setSku(String sku) { this.sku = sku; }
    public String getDescripcion() { return descripcion; }
    public void setDescripcion(String descripcion) { this.descripcion = descripcion; }
    public BigDecimal getCamara() { return camara; }
    public void setCamara(BigDecimal camara) { this.camara = camara; }
    public String getOs() { return os; }
    public void setOs(String os) { this.os = os; }
    public String getPantalla() { return pantalla; }
    public void setPantalla(String pantalla) { this.pantalla = pantalla; }
    public String getProductoUrl() { return productoUrl; }
    public void setProductoUrl(String productoUrl) { this.productoUrl = productoUrl; }
    public Boolean getEstado() { return estado; }
    public void setEstado(Boolean estado) { this.estado = estado; }
    public Long getStockTotal() { return stockTotal; }
    public OffsetDateTime getCreadoEn() { return creadoEn; }
    public OffsetDateTime getActualizadoEn() { return actualizadoEn; }
    public List<ProductoVariante> getVariantes() { return variantes; }
}
```

### 4.3 Entidad `ProductoVariante`

```java
package com.tcnocenter.tcnocenter_backend.model.entity;

import jakarta.persistence.*;
import java.math.BigDecimal;

@Entity
@Table(
    name = "producto_variantes",
    uniqueConstraints = @UniqueConstraint(
        name = "producto_variante_unica",
        columnNames = {"id_producto", "almacenamiento", "ram", "id_color"}
    )
)
public class ProductoVariante {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id_producto_variante")
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "id_producto", nullable = false)
    private Producto producto;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "id_color", nullable = false)
    private Color color;

    @Column(nullable = false)
    private Integer almacenamiento; // en GB (ej. 128, 256, 512)

    @Column(nullable = false)
    private Integer ram; // en GB (ej. 6, 8, 12, 16)

    @Column(name = "sku_variante", length = 100, unique = true)
    private String skuVariante;

    @Column(nullable = false, precision = 14, scale = 2)
    private BigDecimal precio;

    @Column(name = "precio_anterior", precision = 14, scale = 2)
    private BigDecimal precioAnterior;

    /**
     * Columna GENERATED ALWAYS AS (...) STORED en PostgreSQL.
     * Solo lectura: jamás la enviamos en INSERT ni UPDATE.
     */
    @Column(precision = 5, scale = 2, insertable = false, updatable = false)
    private BigDecimal descuento;

    @Column(name = "imagen_url", columnDefinition = "TEXT")
    private String imagenUrl;

    @Column(nullable = false)
    private Integer stock = 0;

    @Column(nullable = false)
    private Boolean estado = true;

    public ProductoVariante() {}

    // Getters y Setters
    public Long getId() { return id; }
    public Producto getProducto() { return producto; }
    public void setProducto(Producto producto) { this.producto = producto; }
    public Color getColor() { return color; }
    public void setColor(Color color) { this.color = color; }
    public Integer getAlmacenamiento() { return almacenamiento; }
    public void setAlmacenamiento(Integer almacenamiento) { this.almacenamiento = almacenamiento; }
    public Integer getRam() { return ram; }
    public void setRam(Integer ram) { this.ram = ram; }
    public String getSkuVariante() { return skuVariante; }
    public void setSkuVariante(String skuVariante) { this.skuVariante = skuVariante; }
    public BigDecimal getPrecio() { return precio; }
    public void setPrecio(BigDecimal precio) { this.precio = precio; }
    public BigDecimal getPrecioAnterior() { return precioAnterior; }
    public void setPrecioAnterior(BigDecimal precioAnterior) { this.precioAnterior = precioAnterior; }
    public BigDecimal getDescuento() { return descuento; }
    public String getImagenUrl() { return imagenUrl; }
    public void setImagenUrl(String imagenUrl) { this.imagenUrl = imagenUrl; }
    public Integer getStock() { return stock; }
    public void setStock(Integer stock) { this.stock = stock; }
    public Boolean getEstado() { return estado; }
    public void setEstado(Boolean estado) { this.estado = estado; }
}
```

### 4.4 DTOs de respuesta (Estructura estilo MercadoLibre)

```java
package com.tcnocenter.tcnocenter_backend.dto.response;

import com.tcnocenter.tcnocenter_backend.model.enums.EstadoStock;
import java.math.BigDecimal;
import java.util.List;

// Color con su código hex para pintar el círculo (swatch) en el frontend
public record ColorResponse(
    Long idColor,
    String nombre,
    String codigoHex
) {}

// Una combinación exacta vendible: Almacenamiento + RAM + Color
public record VarianteResponse(
    Long idVariante,
    String skuVariante,
    Integer almacenamiento,
    Integer ram,
    ColorResponse color,
    BigDecimal precio,
    BigDecimal precioAnterior,
    BigDecimal descuento,
    Integer stock,
    boolean disponible,
    String imagenUrl
) {}

// Opciones agrupadas y ordenadas para renderizar los botones del selector en cascada
public record OpcionesVarianteResponse(
    List<Integer> almacenamientos,
    List<Integer> rams,
    List<ColorResponse> colores
) {}

// Detalle completo que consume producto.html
public record ProductoDetalleResponse(
    Long id,
    String nombre,
    String marca,
    String modelo,
    String categoria,
    String sku,
    String etiqueta,
    String etiquetaColor,
    String descripcion,
    String pantalla,
    BigDecimal camaraPrincipal,
    String os,
    String imagenPrincipal,
    Long stockTotal,
    EstadoStock estadoStock,
    OpcionesVarianteResponse opcionesDisponibles,
    List<VarianteResponse> variantes
) {}

// Tarjeta liviana que consume catalogo.html (muestra el "desde" = precio mínimo)
public record ProductoResumenResponse(
    Long id,
    String nombre,
    String marca,
    String modelo,
    String categoria,
    String etiqueta,
    String etiquetaColor,
    BigDecimal precioDesde,
    BigDecimal precioAnterior,
    BigDecimal descuento,
    String pantalla,
    BigDecimal camaraPrincipal,
    Long stockTotal,
    EstadoStock estadoStock,
    String imagenPrincipal,
    List<Integer> almacenamientos,
    List<Integer> rams,
    List<ColorResponse> colores
) {}

// Wrapper uniforme para paginación
public record PageResponse<T>(
    List<T> content,
    int page,
    int size,
    long totalElements,
    int totalPages
) {
    public static <T> PageResponse<T> from(org.springframework.data.domain.Page<T> p) {
        return new PageResponse<>(p.getContent(), p.getNumber(), p.getSize(),
                p.getTotalElements(), p.getTotalPages());
    }
}
```

### 4.5 `ProductoMapper` (arma la estructura MercadoLibre)

```java
package com.tcnocenter.tcnocenter_backend.mapper;

import com.tcnocenter.tcnocenter_backend.dto.response.*;
import com.tcnocenter.tcnocenter_backend.model.entity.Color;
import com.tcnocenter.tcnocenter_backend.model.entity.Producto;
import com.tcnocenter.tcnocenter_backend.model.entity.ProductoVariante;
import com.tcnocenter.tcnocenter_backend.model.enums.EstadoStock;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;

@Component
public class ProductoMapper {

    private final int umbralStockBajo;

    public ProductoMapper(@Value("${tcnocenter.stock.umbral-bajo:10}") int umbralStockBajo) {
        this.umbralStockBajo = umbralStockBajo;
    }

    public ProductoDetalleResponse toDetalleResponse(Producto producto) {
        // Solo exponemos variantes activas y las ordenamos por almacenamiento -> ram -> precio
        List<ProductoVariante> activas = producto.getVariantes().stream()
                .filter(v -> Boolean.TRUE.equals(v.getEstado()))
                .sorted(Comparator.comparing(ProductoVariante::getAlmacenamiento)
                        .thenComparing(ProductoVariante::getRam)
                        .thenComparing(ProductoVariante::getPrecio))
                .toList();

        List<VarianteResponse> variantesDto = activas.stream()
                .map(this::toVarianteResponse)
                .toList();

        OpcionesVarianteResponse opciones = construirOpcionesDisponibles(activas);

        return new ProductoDetalleResponse(
                producto.getId(),
                producto.getNombre(),
                producto.getMarca().getNombre(),
                producto.getModelo(),
                producto.getCategoria().getNombre(),
                producto.getSku(),
                producto.getEtiqueta() != null ? producto.getEtiqueta().getNombre() : null,
                producto.getEtiqueta() != null ? producto.getEtiqueta().getColor() : null,
                producto.getDescripcion(),
                producto.getPantalla(),
                producto.getCamara(),
                producto.getOs(),
                producto.getProductoUrl(),
                producto.getStockTotal(),
                EstadoStock.calcular(producto.getStockTotal(), umbralStockBajo),
                opciones,
                variantesDto
        );
    }

    public ProductoResumenResponse toResumenResponse(Producto producto) {
        List<ProductoVariante> activas = producto.getVariantes().stream()
                .filter(v -> Boolean.TRUE.equals(v.getEstado()))
                .toList();

        // Para la tarjeta del catálogo tomamos la variante activa más barata ("desde")
        ProductoVariante referencia = activas.stream()
                .min(Comparator.comparing(ProductoVariante::getPrecio))
                .orElse(null);

        OpcionesVarianteResponse opciones = construirOpcionesDisponibles(activas);

        return new ProductoResumenResponse(
                producto.getId(),
                producto.getNombre(),
                producto.getMarca().getNombre(),
                producto.getModelo(),
                producto.getCategoria().getNombre(),
                producto.getEtiqueta() != null ? producto.getEtiqueta().getNombre() : null,
                producto.getEtiqueta() != null ? producto.getEtiqueta().getColor() : null,
                referencia != null ? referencia.getPrecio() : BigDecimal.ZERO,
                referencia != null ? referencia.getPrecioAnterior() : null,
                referencia != null ? referencia.getDescuento() : BigDecimal.ZERO,
                producto.getPantalla(),
                producto.getCamara(),
                producto.getStockTotal(),
                EstadoStock.calcular(producto.getStockTotal(), umbralStockBajo),
                producto.getProductoUrl(),
                opciones.almacenamientos(),
                opciones.rams(),
                opciones.colores()
        );
    }

    private VarianteResponse toVarianteResponse(ProductoVariante v) {
        return new VarianteResponse(
                v.getId(),
                v.getSkuVariante(),
                v.getAlmacenamiento(),
                v.getRam(),
                toColorResponse(v.getColor()),
                v.getPrecio(),
                v.getPrecioAnterior(),
                v.getDescuento() != null ? v.getDescuento() : BigDecimal.ZERO,
                v.getStock(),
                v.getStock() != null && v.getStock() > 0,
                v.getImagenUrl()
        );
    }

    private OpcionesVarianteResponse construirOpcionesDisponibles(List<ProductoVariante> variantes) {
        List<Integer> almacenamientos = variantes.stream()
                .map(ProductoVariante::getAlmacenamiento)
                .distinct()
                .sorted()
                .toList();

        List<Integer> rams = variantes.stream()
                .map(ProductoVariante::getRam)
                .distinct()
                .sorted()
                .toList();

        // LinkedHashMap elimina colores duplicados conservando orden alfabético
        var coloresPorId = new LinkedHashMap<Long, ColorResponse>();
        variantes.stream()
                .map(ProductoVariante::getColor)
                .sorted(Comparator.comparing(Color::getNombre))
                .forEach(c -> coloresPorId.putIfAbsent(c.getId(), toColorResponse(c)));

        return new OpcionesVarianteResponse(almacenamientos, rams, List.copyOf(coloresPorId.values()));
    }

    private ColorResponse toColorResponse(Color c) {
        return new ColorResponse(c.getId(), c.getNombre(), c.getCodigoHex());
    }
}
```

### 4.6 `ProductoRepository` y `ProductoSpecifications`

```java
package com.tcnocenter.tcnocenter_backend.repository;

import com.tcnocenter.tcnocenter_backend.model.entity.Producto;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import java.util.Optional;

public interface ProductoRepository
        extends JpaRepository<Producto, Long>, JpaSpecificationExecutor<Producto> {

    /**
     * Carga en una sola consulta el producto junto con su marca, categoría,
     * etiqueta, variantes y el color de cada variante (evita N+1 queries).
     */
    @EntityGraph(attributePaths = {
            "marca", "categoria", "etiqueta", "variantes", "variantes.color"
    })
    Optional<Producto> findDetalleByIdAndEstadoTrue(Long id);
}
```

```java
package com.tcnocenter.tcnocenter_backend.repository;

import com.tcnocenter.tcnocenter_backend.dto.request.ProductoFiltroRequest;
import com.tcnocenter.tcnocenter_backend.model.entity.Producto;
import com.tcnocenter.tcnocenter_backend.model.entity.ProductoVariante;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import jakarta.persistence.criteria.Subquery;
import org.springframework.data.jpa.domain.Specification;
import java.util.ArrayList;
import java.util.List;

/**
 * Construye filtros dinámicos para GET /api/v1/productos.
 * Usa EXISTS sobre producto_variantes para no duplicar filas al paginar.
 */
public final class ProductoSpecifications {

    private ProductoSpecifications() {}

    public static Specification<Producto> conFiltrosPublicos(ProductoFiltroRequest f) {
        return (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();

            // En el catálogo público solo se muestran productos activos
            predicates.add(cb.isTrue(root.get("estado")));

            // Búsqueda por texto (nombre, modelo, sku o marca)
            if (f.q() != null && !f.q().isBlank()) {
                String patron = "%" + f.q().trim().toLowerCase() + "%";
                predicates.add(cb.or(
                        cb.like(cb.lower(root.get("nombre")), patron),
                        cb.like(cb.lower(root.get("modelo")), patron),
                        cb.like(cb.lower(root.get("sku")), patron),
                        cb.like(cb.lower(root.get("marca").get("nombre")), patron)
                ));
            }

            if (f.marcas() != null && !f.marcas().isEmpty()) {
                predicates.add(root.get("marca").get("nombre").in(f.marcas()));
            }

            if (f.categoria() != null && !f.categoria().isBlank()) {
                predicates.add(cb.equal(cb.lower(root.get("categoria").get("nombre")),
                        f.categoria().trim().toLowerCase()));
            }

            if (f.etiquetas() != null && !f.etiquetas().isEmpty()) {
                predicates.add(root.get("etiqueta").get("nombre").in(f.etiquetas()));
            }

            // Filtros que dependen de variantes: precio, almacenamiento, RAM, color, ofertas
            boolean tieneFiltrosVariante = f.precioMin() != null || f.precioMax() != null
                    || (f.almacenamientos() != null && !f.almacenamientos().isEmpty())
                    || (f.rams() != null && !f.rams().isEmpty())
                    || (f.colores() != null && !f.colores().isEmpty())
                    || Boolean.TRUE.equals(f.soloOfertas());

            if (tieneFiltrosVariante) {
                Subquery<Long> sq = query.subquery(Long.class);
                Root<ProductoVariante> v = sq.from(ProductoVariante.class);
                List<Predicate> vp = new ArrayList<>();

                vp.add(cb.equal(v.get("producto"), root));
                vp.add(cb.isTrue(v.get("estado")));

                if (f.precioMin() != null) vp.add(cb.ge(v.get("precio"), f.precioMin()));
                if (f.precioMax() != null) vp.add(cb.le(v.get("precio"), f.precioMax()));
                if (f.almacenamientos() != null && !f.almacenamientos().isEmpty()) {
                    vp.add(v.get("almacenamiento").in(f.almacenamientos()));
                }
                if (f.rams() != null && !f.rams().isEmpty()) {
                    vp.add(v.get("ram").in(f.rams()));
                }
                if (f.colores() != null && !f.colores().isEmpty()) {
                    vp.add(v.get("color").get("nombre").in(f.colores()));
                }
                if (Boolean.TRUE.equals(f.soloOfertas())) {
                    vp.add(cb.greaterThan(v.get("descuento"), java.math.BigDecimal.ZERO));
                }

                sq.select(v.get("id")).where(vp.toArray(Predicate[]::new));
                predicates.add(cb.exists(sq));
            }

            return cb.and(predicates.toArray(Predicate[]::new));
        };
    }
}
```

### 4.7 `ProductoService` y `ProductoServiceImpl`

```java
package com.tcnocenter.tcnocenter_backend.service;

import com.tcnocenter.tcnocenter_backend.dto.request.ProductoFiltroRequest;
import com.tcnocenter.tcnocenter_backend.dto.response.PageResponse;
import com.tcnocenter.tcnocenter_backend.dto.response.ProductoDetalleResponse;
import com.tcnocenter.tcnocenter_backend.dto.response.ProductoResumenResponse;
import org.springframework.data.domain.Pageable;

public interface ProductoService {
    PageResponse<ProductoResumenResponse> listarCatalogo(ProductoFiltroRequest filtro, Pageable pageable);
    ProductoDetalleResponse obtenerDetalle(Long id);
}
```

```java
package com.tcnocenter.tcnocenter_backend.service.impl;

import com.tcnocenter.tcnocenter_backend.dto.request.ProductoFiltroRequest;
import com.tcnocenter.tcnocenter_backend.dto.response.PageResponse;
import com.tcnocenter.tcnocenter_backend.dto.response.ProductoDetalleResponse;
import com.tcnocenter.tcnocenter_backend.dto.response.ProductoResumenResponse;
import com.tcnocenter.tcnocenter_backend.exception.RecursoNoEncontradoException;
import com.tcnocenter.tcnocenter_backend.mapper.ProductoMapper;
import com.tcnocenter.tcnocenter_backend.model.entity.Producto;
import com.tcnocenter.tcnocenter_backend.repository.ProductoRepository;
import com.tcnocenter.tcnocenter_backend.repository.ProductoSpecifications;
import com.tcnocenter.tcnocenter_backend.service.ProductoService;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class ProductoServiceImpl implements ProductoService {

    private final ProductoRepository productoRepository;
    private final ProductoMapper productoMapper;

    public ProductoServiceImpl(ProductoRepository productoRepository,
                               ProductoMapper productoMapper) {
        this.productoRepository = productoRepository;
        this.productoMapper = productoMapper;
    }

    @Override
    public PageResponse<ProductoResumenResponse> listarCatalogo(ProductoFiltroRequest filtro,
                                                                Pageable pageable) {
        var spec = ProductoSpecifications.conFiltrosPublicos(filtro);
        Page<ProductoResumenResponse> pagina = productoRepository
                .findAll(spec, pageable)
                .map(productoMapper::toResumenResponse);
        return PageResponse.from(pagina);
    }

    @Override
    public ProductoDetalleResponse obtenerDetalle(Long id) {
        Producto producto = productoRepository.findDetalleByIdAndEstadoTrue(id)
                .orElseThrow(() -> new RecursoNoEncontradoException("Producto no encontrado con id: " + id));
        return productoMapper.toDetalleResponse(producto);
    }
}
```

### 4.8 `ProductoController`

```java
package com.tcnocenter.tcnocenter_backend.controller;

import com.tcnocenter.tcnocenter_backend.dto.request.ProductoFiltroRequest;
import com.tcnocenter.tcnocenter_backend.dto.response.PageResponse;
import com.tcnocenter.tcnocenter_backend.dto.response.ProductoDetalleResponse;
import com.tcnocenter.tcnocenter_backend.dto.response.ProductoResumenResponse;
import com.tcnocenter.tcnocenter_backend.service.ProductoService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.web.PageableDefault;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.util.List;

@RestController
@RequestMapping("/api/v1/productos")
@Tag(name = "Productos", description = "Catálogo público y selector de variantes")
public class ProductoController {

    private final ProductoService productoService;

    public ProductoController(ProductoService productoService) {
        this.productoService = productoService;
    }

    @GetMapping
    @Operation(summary = "Listar productos con filtros y paginación")
    public PageResponse<ProductoResumenResponse> listar(
            @RequestParam(required = false) String q,
            @RequestParam(name = "marca", required = false) List<String> marcas,
            @RequestParam(required = false) String categoria,
            @RequestParam(required = false) BigDecimal precioMin,
            @RequestParam(required = false) BigDecimal precioMax,
            @RequestParam(name = "almacenamiento", required = false) List<Integer> almacenamientos,
            @RequestParam(name = "ram", required = false) List<Integer> rams,
            @RequestParam(name = "color", required = false) List<String> colores,
            @RequestParam(name = "etiqueta", required = false) List<String> etiquetas,
            @RequestParam(required = false) Boolean soloOfertas,
            @PageableDefault(size = 16, sort = "id", direction = Sort.Direction.ASC) Pageable pageable
    ) {
        var filtro = new ProductoFiltroRequest(
                q, marcas, categoria, precioMin, precioMax,
                almacenamientos, rams, colores, etiquetas, soloOfertas
        );
        return productoService.listarCatalogo(filtro, pageable);
    }

    @GetMapping("/{id}")
    @Operation(summary = "Obtener detalle del producto con sus variantes para el selector en cascada")
    public ProductoDetalleResponse obtenerDetalle(@PathVariable Long id) {
        return productoService.obtenerDetalle(id);
    }
}
```

### 4.9 `GlobalExceptionHandler` y `ApiError`

```java
package com.tcnocenter.tcnocenter_backend.dto.response;

import java.time.OffsetDateTime;
import java.util.List;

public record ApiError(
    OffsetDateTime timestamp,
    int status,
    String error,
    String code,
    String message,
    String path,
    List<FieldDetail> details
) {
    public record FieldDetail(String field, String message) {}
}
```

```java
package com.tcnocenter.tcnocenter_backend.exception;

import com.tcnocenter.tcnocenter_backend.dto.response.ApiError;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.time.OffsetDateTime;
import java.util.List;

@RestControllerAdvice
public class GlobalExceptionHandler {

    @ExceptionHandler(RecursoNoEncontradoException.class)
    public ResponseEntity<ApiError> manejarNoEncontrado(
            RecursoNoEncontradoException ex, HttpServletRequest request) {
        return responder(HttpStatus.NOT_FOUND, "RECURSO_NO_ENCONTRADO", ex.getMessage(), request, List.of());
    }

    @ExceptionHandler(StockInsuficienteException.class)
    public ResponseEntity<ApiError> manejarStockInsuficiente(
            StockInsuficienteException ex, HttpServletRequest request) {
        return responder(HttpStatus.CONFLICT, "STOCK_INSUFICIENTE", ex.getMessage(), request, List.of());
    }

    @ExceptionHandler(ReglaNegocioException.class)
    public ResponseEntity<ApiError> manejarReglaNegocio(
            ReglaNegocioException ex, HttpServletRequest request) {
        return responder(HttpStatus.UNPROCESSABLE_ENTITY, "REGLA_NEGOCIO", ex.getMessage(), request, List.of());
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiError> manejarValidacion(
            MethodArgumentNotValidException ex, HttpServletRequest request) {
        List<ApiError.FieldDetail> detalles = ex.getBindingResult().getFieldErrors().stream()
                .map(err -> new ApiError.FieldDetail(err.getField(), err.getDefaultMessage()))
                .toList();
        return responder(HttpStatus.BAD_REQUEST, "VALIDACION_FALLIDA",
                "Hay campos inválidos en la solicitud", request, detalles);
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<ApiError> manejarIntegridad(
            DataIntegrityViolationException ex, HttpServletRequest request) {
        return responder(HttpStatus.CONFLICT, "CONFLICTO_DATOS",
                "La operación viola una restricción de unicidad o integridad en la base de datos",
                request, List.of());
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiError> manejarErrorGenerico(
            Exception ex, HttpServletRequest request) {
        return responder(HttpStatus.INTERNAL_SERVER_ERROR, "ERROR_INTERNO",
                "Ocurrió un error inesperado. Intenta de nuevo más tarde.", request, List.of());
    }

    private ResponseEntity<ApiError> responder(HttpStatus status, String code, String message,
                                               HttpServletRequest request,
                                               List<ApiError.FieldDetail> details) {
        ApiError body = new ApiError(
                OffsetDateTime.now(),
                status.value(),
                status.getReasonPhrase(),
                code,
                message,
                request.getRequestURI(),
                details
        );
        return ResponseEntity.status(status).body(body);
    }
}
```
