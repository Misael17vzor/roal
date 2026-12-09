# Workflows del Usuario: Sucursal Estación 33 (`estacion33`)

El rol **`estacion33`** está diseñado para sucursales de Estación 33 que solicitan abastecimiento al almacén con **Tarifa Preferencial Estación 33** (`precio_est33 ?? precio_venta`).

---

## 1. Mapa de Navegación y Restricciones

- **Vistas disponibles en `Navbar`:** únicamente **Levantar Pedido** (`/pedidos`) y botón **Salir**.
- **Tarifa aplicada:** fija en **`TARIFA EST. 33`** (insignia `Tarifa Preferencial Estación 33`, sin selector manual de tarifa).
- **Datos del cliente:** toma automáticamente `perfil.nombre` y `perfil.telefono` como contacto de la orden.
- **Visibilidad de historial:** en **Mis Pedidos Recientes** únicamente ve los pedidos creados por su propio usuario (`usuario_id === perfil.id`, últimos 30 registros).
- **Módulos restringidos:** no tiene acceso a `Inicio`, `Operaciones`, `Productos`, `Reportes` ni `Configuración`.

---

## 2. Workflows Principales de Estación 33

### Workflow A: Levantar Nuevo Pedido con Tarifa Estación 33 (`/pedidos`)

```mermaid
flowchart TD
    A["Inicia sesión en /login -> Entra a /pedidos"] --> B["Visualiza catálogo con Tarifa Preferencial Estación 33"]
    B --> C["Filtra por nombre/código ROB-... o categoría"]
    C --> D["Ajusta cantidades (- / + o captura decimal directa)"]
    D --> E["Revisa Pedido Actual: subtotales y Total estimado"]
    E --> F["Ajusta Fecha/hora requerida de entrega y Notas"]
    F --> G["Clic en 'Confirmar Pedido'"]
    G --> H["Crea orden SALIDA WH/OUT/XXXXX (tipo_cliente: ESTACION_33, estado: Disponible)"]
    H --> I["Dispara WhatsApp NUEVO_PEDIDO a Admins y Almacenistas"]
    I --> J["Aparece en 'Mis Pedidos Recientes' con estado 'En preparación'"]
```

---

### Workflow B: Consultar Detalle y Seguimiento de Pedidos (`/pedidos`)

1. En la tarjeta **Mis Pedidos Recientes**, cada pedido muestra su estado visual:
   - **`En preparación`** (`Disponible` en almacén).
   - **`Entregado`** (`Hecho`, ya validado con firmas y descontado de inventario).
   - **`Cancelado`** (`Cancelado`).
2. Al hacer clic en un pedido se abre el modal de detalle:
   - Si está **`En preparación`**, muestra cantidad **Pedida**, precio unitario y subtotal.
   - Si ya fue **`Entregado`**, muestra adicionalmente la columna **`Entregado`** (`cantidad_real`) para validar lo realmente surtido por almacén, junto con las notas y total final.

---

### Workflow C: Repetir un Pedido Anterior (`/pedidos`)

1. Abre el detalle de cualquier pedido en **Mis Pedidos Recientes**.
2. Haz clic en **`↻ Volver a pedir estos productos`**.
3. El sistema carga automáticamente los productos y cantidades del pedido previo al **Pedido Actual** (manteniendo la tarifa `ESTACION_33`), permitiendo modificar cantidades o agregar más productos antes de confirmar.
