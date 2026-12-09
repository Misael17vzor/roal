# Workflows del Usuario: Almacenista (`almacenista`)

El rol **`almacenista`** gestiona la operación diaria de inventario: recepción de mercancía de proveedores, preparación y entrega de pedidos con firma digital, consulta/actualización de catálogo y análisis operativo de movimientos.

---

## 1. Mapa de Navegación Disponible

- **Inicio** (`/`): Resumen de inventario con accesos directos a `Recepciones` y `Órdenes de entrega` (`Con demora`, `En espera`, `Por recibir`, `Por entregar`).
- **Levantar Pedido** (`/pedidos`): Portal con selector de tarifa (`Estación 33` / `Cliente Normal`), captura manual de cliente/teléfono e historial de los últimos 30 pedidos globales. *(No muestra la columna de `Costo` ni precios comparativos de otras tarifas en el catálogo).*
- **Operaciones** (`/operaciones?tipo=ENTRADA`, `/operaciones?tipo=SALIDA`, `/operaciones/[id]`): Ejecución completa de entradas y salidas. *(No tiene acceso a `/operaciones/ajustes`.)*
- **Productos** (`/productos`): Gestión de datos descriptivos del catálogo (nombre, código, categoría, unidad, proveedor, stock mínimo). *(La columna `Costo` está oculta y los campos `Costo de compra`, `Precio Est. 33`, `Precio otros clientes` y `Stock a la mano` permanecen deshabilitados y bloqueados por `stockService` y RLS).*
- **Reportes** (`/reportes`): Análisis de movimientos en cantidades y número de órdenes. *(No tiene acceso a `Importe ($)`, `/reportes/precios` ni `/configuracion`).*

---

## 2. Workflows Principales del Almacenista

### Workflow A: Tablero de Inicio y Filtros Rápidos (`/`)

```mermaid
flowchart TD
    A["Entra a Inicio (/)"] --> B["Ve tarjetas Recepciones (ENTRADA) y Órdenes de entrega (SALIDA)"]
    B --> C{"¿Qué necesita atender?"}
    C -- "Botón morado (X Por recibir / X Por entregar)" --> D["Abre /operaciones?tipo=...&filtro=pendientes"]
    C -- "Con demora" --> E["Abre /operaciones?tipo=...&filtro=demora"]
    C -- "En espera (Borradores)" --> F["Abre /operaciones?tipo=...&filtro=espera"]
    C -- "Clic en barra temporal (Ayer/Hoy/Mañana)" --> G["Abre /operaciones filtrado por fecha"]
    C -- "+ Nueva" --> H["Crea transferencia en Borrador y abre /operaciones/[id]"]
```

---

### Workflow B: Recepción de Mercancía (`ENTRADA` — `WH/IN/XXXXX`)

```mermaid
flowchart TD
    A["Crear o abrir Recepción (/operaciones?tipo=ENTRADA)"] --> B["En Borrador: definir Proveedor, Fecha programada y Documento origen"]
    B --> C["Agregar líneas de productos y Demanda esperada"]
    C --> D["Clic en 'Marcar como por realizar'"]
    D --> E["Estado: Disponible + WhatsApp ORDEN_EN_CURSO al staff"]
    E --> F["Capturar cantidad real Recibida y Costo unit. ($)"]
    F --> G["Capturar Firma y Nombre de Entrega (Proveedor) y Recibe (Almacén)"]
    G --> H["Clic en 'Validar'"]
    H --> I["Suma stock_actual y actualiza costo del producto si costo > 0"]
    I --> J["Estado: Hecho (Solo lectura)"]
```

---

### Workflow C: Despacho y Entrega de Pedidos (`SALIDA` — `WH/OUT/XXXXX`)

1. Recibe alerta por WhatsApp (`NUEVO_PEDIDO`) cuando un cliente o miembro del staff levanta un pedido en `/pedidos` (el pedido nace directamente en estado **`Disponible`**).
2. Entra a **Operaciones → Órdenes de entrega** (`/operaciones?tipo=SALIDA`) y abre el folio correspondiente (`/operaciones/[id]`).
3. Verifica existencias y ajusta la columna **`Entregado`** (`cantidad_real`) si se surtió una cantidad distinta a la **`Demanda`**.
4. Captura ambas firmas digitales en **`PadFirma`**:
   - **Entrega (Almacén):** firma y nombre del almacenista.
   - **Recibe (Cliente / Destinatario):** firma y nombre de quien recibe.
5. Da clic en **`Validar`** (habilitado solo cuando ambas firmas y nombres están completos):
   - El sistema verifica que haya `stock_actual` suficiente para cada producto acumulado; si falta stock, detiene la validación con un mensaje indicando disponible vs. solicitado.
   - Si hay stock suficiente, descuenta de `productos.stock_actual`, cambia el estado a **`Hecho`** y envía notificación WhatsApp **`PEDIDO_ENTREGADO`** con el detalle y nombres de entrega/recepción.

---

### Workflow D: Levantar Pedido por Cuenta de un Cliente (`/pedidos`)

1. En `/pedidos`, selecciona en la barra superior la lista de precios a aplicar: **`Estación 33`** o **`Cliente Normal`**.
2. Busca productos, define cantidades con `-`, `+` o escritura directa (soporta decimales).
3. En la columna derecha captura **Nombre del cliente / sucursal**, **Teléfono WhatsApp (opcional)**, **Fecha requerida** y **Notas**.
4. Presiona **`Confirmar Pedido`**: genera folio `WH/OUT/XXXXX` en estado `Disponible`, notifica por WhatsApp y limpia el carrito.

---

### Workflow E: Registro de Notas / Mensajes en Ficha (Chatter)

En `/operaciones/[id]`, el panel lateral permite:
- **`Enviar mensaje`:** comentario operativo visible en el historial del documento.
- **`Registrar una nota`:** nota interna resaltada en amarillo (ej. incidencias, faltantes o acuerdos de entrega).
