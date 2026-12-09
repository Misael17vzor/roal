# Workflows del Usuario: Comprador Externo (`comprador`)

El rol **`comprador`** corresponde a clientes externos que realizan pedidos en línea utilizando la **Tarifa Estándar / Cliente Normal** (`precio_otros ?? precio_venta`).

---

## 1. Mapa de Navegación y Restricciones

- **Vistas disponibles en `Navbar`:** únicamente **Levantar Pedido** (`/pedidos`) y botón **Salir**.
- **Tarifa aplicada:** fija en **`TARIFA NORMAL`** (insignia `Tarifa Cliente`, usando `precio_otros ?? precio_venta`).
- **Datos del cliente:** toma automáticamente `perfil.nombre` y `perfil.telefono` como contacto de la orden.
- **Visibilidad de historial:** en **Mis Pedidos Recientes** únicamente ve sus propios pedidos (`usuario_id === perfil.id`, últimos 30 registros).
- **Módulos restringidos:** no tiene acceso a `Inicio`, `Operaciones`, `Productos`, `Reportes`, `Histórico de precios` ni `Configuración`.

---

## 2. Workflows Principales del Comprador

### Workflow A: Levantar Pedido de Cliente Normal (`/pedidos`)

```mermaid
flowchart TD
    A["Inicia sesión en /login -> Entra a /pedidos"] --> B["Visualiza catálogo con Tarifa Cliente (precio_otros)"]
    B --> C["Busca productos por nombre, código o categoría"]
    C --> D["Agrega cantidades al carrito (- / + o captura manual)"]
    D --> E["Selecciona Fecha/hora requerida de entrega y Notas"]
    E --> F["Clic en 'Confirmar Pedido'"]
    F --> G["Crea orden SALIDA WH/OUT/XXXXX (tipo_cliente: EXTERNO, estado: Disponible)"]
    G --> H["Envía WhatsApp NUEVO_PEDIDO a Admins y Almacenistas"]
    H --> I["Pedido visible en 'Mis Pedidos Recientes' como 'En preparación'"]
```

---

### Workflow B: Seguimiento de Entrega y Recompra (`/pedidos`)

1. **Seguimiento de estado:**
   - **`En preparación`:** pedido recibido por almacén, pendiente de surtido y entrega.
   - **`Entregado`:** pedido validado en almacén con firmas de entrega/recepción.
   - **`Cancelado`:** orden cancelada.
2. **Validación de cantidades surtidas:**
   - Al abrir un pedido **`Entregado`** en el modal, se compara la columna **`Pedido`** contra **`Entregado`** y se calcula el total con base en las cantidades reales entregadas.
3. **Recompra rápida:**
   - Con el botón **`↻ Volver a pedir estos productos`** dentro del modal de detalle, el comprador recarga los mismos artículos en el carrito actual para ajustar y confirmar un nuevo pedido en segundos.
