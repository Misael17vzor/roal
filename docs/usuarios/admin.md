# Workflows del Usuario: Administrador (`admin`)

El rol **`admin`** tiene control total sobre operación de almacén, catálogo de productos, costos, tarifas, analítica financiera, administración de usuarios y pruebas de notificaciones WhatsApp.

---

## 1. Mapa de Navegación Disponible

- **Inicio** (`/`): Panel con tarjetas de `Recepciones` y `Órdenes de entrega`.
- **Levantar Pedido** (`/pedidos`): Portal con vista de costos, tarifas `Est. 33` y `Normal`, selector manual de tarifa y cliente, e historial global de los últimos 30 pedidos.
- **Operaciones** (`/operaciones?tipo=ENTRADA`, `/operaciones?tipo=SALIDA`, `/operaciones/[id]` y `/operaciones/ajustes`): Gestión completa de recepciones, entregas con firma digital y ajustes físicos de inventario.
- **Productos** (`/productos`): Alta, edición, agrupación por categoría, costos, precios y ajustes de stock.
- **Reportes** (`/reportes` y `/reportes/precios`): Análisis de movimientos con medida `Importe ($)` y módulo exclusivo de Histórico de Precios.
- **Configuración** (`/configuracion`): Administración de usuarios y panel de pruebas de WhatsApp Cloud API.

---

## 2. Workflows Principales del Administrador

### Workflow A: Alta, Edición y Eliminación de Usuarios (`/configuracion`)

```mermaid
flowchart TD
    A["Entra a /configuracion"] --> B{"¿Acción?"}
    B -- "Crear usuario" --> C["Llena Nombre, Alias, Rol, Correo, Teléfono WA (10 dígitos) y Contraseña"]
    C --> D["POST /api/admin/usuarios -> Crea en Supabase Auth + tabla perfiles"]
    B -- "Editar usuario" --> E["Clic en fila de la tabla -> Carga formulario"]
    E --> F["Modifica datos/rol/teléfono o nueva contraseña (opcional)"]
    F --> G["PUT /api/admin/usuarios -> Actualiza Auth + perfiles"]
    B -- "Eliminar usuario" --> H["Clic en ícono papelera -> Confirmar eliminación"]
    H --> I["DELETE /api/admin/usuarios?id=... -> Elimina de perfiles y Auth"]
    D --> J["Invalida caché 'perfiles' y 'whatsapp_estado'"]
    G --> J
    I --> J
```

> **Importante:** Todos los usuarios con rol `admin` o `almacenista` que tengan teléfono registrado quedan incluidos automáticamente como destinatarios de alertas WhatsApp.

---

### Workflow B: Prueba y Monitoreo de Notificaciones WhatsApp (`/configuracion`)

1. En el panel **Notificaciones WhatsApp (Meta Cloud API)**, verifica la insignia `Conectado (v25.0)` y la lista de **Destinatarios activos** (perfiles `admin`/`almacenista` + `WHATSAPP_STAFF_NUMBERS`).
2. **Probar plantilla (`hello_world`):** envía `POST /api/whatsapp/notificar` con `evento: 'PRUEBA', modoPrueba: 'template'`. Útil para verificar conectividad y abrir la ventana de 24 h en modo pruebas.
3. **Probar mensaje de pedido (texto):** envía `evento: 'PRUEBA', modoPrueba: 'text'`.
4. Revisa el resultado por teléfono (`✅ Enviado (ID: ...)` o código de error de Meta, ej. `131030` si falta agregar el número en Meta o `131047` si está fuera de la ventana de 24 h).

---

### Workflow C: Gestión de Catálogo, Costos y Tarifas (`/productos`)

```mermaid
flowchart LR
    A["/productos"] --> B["Filtrar por texto, categoría o estado (Stock bajo / Con existencias / Sin precio)"]
    B --> C["Clic en Nuevo o en fila existente"]
    C --> D["Pestaña Información general: Categoría, Código, Unidad, Precio Est. 33, Precio otros, Costo"]
    D --> E["Pestaña Inventario: Proveedor, Stock a la mano, Stock mínimo"]
    E --> F["Guardar -> inventarioService.guardarProducto()"]
```

---

### Workflow D: Auditoría de Costos, Márgenes e Histórico de Precios (`/reportes` y `/reportes/precios`)

1. **Análisis de movimientos (`/reportes`):**
   - Activa la medida **`Importe ($)`** (exclusiva para `admin`, junto a `Cantidad` y `Número de órdenes`).
   - Alterna entre **Tabla dinámica** (agrupando por producto, tipo, recolección, estado, fecha, categoría o contacto) y **Gráfica** (`Barras` o `Pastel`).
   - Exporta a CSV con `Exportar Excel (CSV)`.
2. **Histórico de precios (`/reportes/precios` — exclusivo `admin`):**
   - Vista consolidada con último cambio de **Compra (Costo)**, **Estación 33**, **Venta Normal** y **Margen %** por producto.
   - Clic en cualquier producto para abrir la gráfica SVG comparativa y la bitácora cronológica de cambios (`productos_historial_precios`), con opción de exportar a CSV.

---

### Workflow E: Levantamiento de Pedidos y Validación Operativa

- En **`/pedidos`**: ve columnas adicionales de `Costo`, `Est. 33` y `Normal`, selecciona tarifa manual (`Estación 33` o `Cliente Normal`) y consulta los últimos 30 pedidos de cualquier usuario.
- En **`/operaciones/[id]`**: puede cambiar la lista de precios de una salida, aprobar a `Disponible`, capturar firmas y validar (`Hecho`) o cancelar (`Cancelado`).

### Workflow F: Ajuste Físico de Inventario (`/operaciones/ajustes`)

1. Entra desde **Operaciones → Ajuste de inventario** (opción visible solo para `admin`).
2. En **Nuevo Ajuste de Inventario**, busca o filtra productos, captura la **Cantidad real contada** y revisa la **Diferencia** calculada en vivo.
3. Selecciona el **Motivo**, escribe observaciones, dibuja la **Firma Digital** en `<canvas>` y pulsa **Aplicar ajuste**.
4. El RPC `registrar_ajuste_inventario` valida `rol = 'admin'` en servidor, guarda el folio `WH/ADJ/XXXX`, actualiza `productos.stock_actual` y registra trazabilidad en `WH/INV/XXXXX` (`Hecho`).
5. En **Historial de Ajustes**, consulta cada ajuste aplicado con sus líneas (stock anterior vs. nuevo vs. diferencia) y la imagen de la firma capturada.
