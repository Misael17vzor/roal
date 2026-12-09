# Documentación del Sistema ROAL — Inventario, Pedidos y Operaciones

Sistema web de gestión de inventarios, pedidos, recepciones, entregas con firma digital, reportes analíticos y notificaciones internas por WhatsApp, construido con **Next.js 16 (App Router)**, **Supabase (Auth + PostgreSQL)** y **Meta WhatsApp Cloud API (`v25.0`)**.

---

## 1. Tipos de Usuario (Roles) y Matriz de Acceso

Los roles se definen en [`types/stock.ts`](../types/stock.ts) (`RolUsuario`) y controlan tanto el menú de [`Navbar.tsx`](../components/Navbar.tsx) como las acciones disponibles dentro de cada módulo.

| Módulo / Ruta | `admin` (Administrador) | `almacenista` (Almacenista) | `estacion33` (Sucursal Est. 33) | `comprador` (Cliente externo) |
| :--- | :---: | :---: | :---: | :---: |
| `/login` (Acceso / Registro) | ✅ | ✅ | ✅ | ✅ |
| `/` (Resumen de inventario) | ✅ | ✅ | ❌ | ❌ |
| `/pedidos` (Levantar pedido) | ✅ (selector tarifa + cliente manual + columnas costo/tarifas) | ✅ (selector tarifa + cliente manual) | ✅ (tarifa `ESTACION_33`, solo sus pedidos) | ✅ (tarifa `EXTERNO`, solo sus pedidos) |
| `/operaciones` y `/operaciones/[id]` | ✅ | ✅ | ❌ | ❌ |
| `/operaciones/ajustes` (Ajuste de inventario) | ✅ (con firma digital + RPC) | ❌ | ❌ | ❌ |
| `/productos` (Catálogo y stock) | ✅ (edición completa + costo) | ✅ (sin columna costo ni edición de precios/stock) | ❌ | ❌ |
| `/reportes` (Análisis de movimientos) | ✅ (incluye medida `Importe ($)`) | ✅ (sin medida `Importe ($)`) | ❌ | ❌ |
| `/reportes/precios` (Histórico de precios) | ✅ | ❌ | ❌ | ❌ |
| `/configuracion` (Usuarios y pruebas WA) | ✅ | ❌ | ❌ | ❌ |

### Guías detalladas por tipo de usuario
- [Administrador (`admin`)](./usuarios/admin.md)
- [Almacenista (`almacenista`)](./usuarios/almacenista.md)
- [Sucursal Estación 33 (`estacion33`)](./usuarios/estacion33.md)
- [Comprador / Cliente externo (`comprador`)](./usuarios/comprador.md)

---

## 2. Arquitectura de Workflows Globales

### 2.1 Flujo de Autenticación y Redirección

```mermaid
flowchart TD
    A["Usuario entra a /login"] --> B{"¿Tiene cuenta?"}
    B -- "Sí" --> C["signInWithPassword() en Supabase Auth"]
    B -- "No" --> D["signUp() con nombre, correo y contraseña"]
    C --> E["Carga perfil desde tabla perfiles"]
    D --> E
    E --> F{"Rol del usuario"}
    F -- "admin / almacenista" --> G["Acceso completo a Inicio (/), Operaciones, Productos, Reportes y Pedidos"]
    F -- "estacion33 / comprador" --> H["Portal de Pedidos (/pedidos) con tarifa asignada"]
```

---

### 2.2 Flujo End-to-End de Pedido y Entrega (`SALIDA` — `WH/OUT/XXXXX`)

```mermaid
sequenceDiagram
    actor C as Cliente / Staff (/pedidos)
    participant DB as Supabase (transferencias / lineas)
    participant WA as /api/whatsapp/notificar
    actor A as Almacenista / Admin (/operaciones/[id])

    C->>DB: Crea orden SALIDA (estado: Disponible, folio WH/OUT/...)
    C->>DB: Inserta transferencia_lineas con precio según tarifa
    C->>WA: POST evento NUEVO_PEDIDO
    WA-->>A: WhatsApp a todos los admin y almacenista
    A->>DB: Abre /operaciones/[id], ajusta cantidades reales entregadas
    A->>A: Captura firma y nombre de Entrega y Recibe (PadFirma)
    A->>DB: Clic en Validar -> verifica stock_actual >= cantidad
    DB-->>A: Descuenta stock_actual y cambia estado a Hecho
    A->>WA: POST evento PEDIDO_ENTREGADO
    WA-->>A: WhatsApp de confirmación con entregadoPor y recibidoPor
```

---

### 2.3 Flujo de Recepción de Mercancía (`ENTRADA` — `WH/IN/XXXXX`)

```mermaid
flowchart LR
    A["Crear Recepción (/ o /operaciones?tipo=ENTRADA)"] --> B["Estado: Borrador (WH/IN/XXXXX)"]
    B --> C["Agregar productos, demanda y proveedor"]
    C --> D["Clic: Marcar como por realizar"]
    D --> E["Estado: Disponible + WhatsApp ORDEN_EN_CURSO"]
    E --> F["Capturar Recibido, Costo unit. ($) y ambas firmas"]
    F --> G["Clic: Validar"]
    G --> H["Suma stock_actual y actualiza costo del producto si > 0"]
    H --> I["Estado: Hecho (Solo lectura)"]
```

---

### 2.4 Flujo de Notificaciones WhatsApp (Meta Cloud API)

Endpoint: [`app/api/whatsapp/notificar/route.ts`](../app/api/whatsapp/notificar/route.ts)  
Helper cliente: [`lib/whatsapp.ts`](../lib/whatsapp.ts)

```mermaid
flowchart TD
    E1["Eventos: NUEVO_PEDIDO | ORDEN_EN_CURSO | PEDIDO_ENTREGADO | PRUEBA"] --> API["POST /api/whatsapp/notificar"]
    API --> Q1["Consulta perfiles WHERE rol IN ('admin', 'almacenista')"]
    API --> Q2["Lee WHATSAPP_STAFF_NUMBERS de .env.local"]
    Q1 --> DEDUP["Normaliza MX (52 + 10 dígitos) y deduplica"]
    Q2 --> DEDUP
    DEDUP --> SEND["Envío paralelo a Meta Graph API v25.0"]
    SEND --> CHK{"¿Error #131030?"}
    CHK -- "Sí" --> RETRY["Reintenta alternando prefijo 52 <-> 521"]
    CHK -- "No" --> RES["Devuelve { ok, enviados, fallidos, resultados }"]
    RETRY --> RES
```

- **Nunca bloquea la operación:** [`notificarStaffPorWhatsApp`](../lib/whatsapp.ts) captura errores de red o respuestas parciales para que un fallo en Meta no impida registrar pedidos o validar entregas.

---

### 2.5 Sistema de Caché en Memoria, Barra de Progreso y Skeletons

Implementado en [`lib/cache.ts`](../lib/cache.ts), [`components/SkeletonTabla.tsx`](../components/SkeletonTabla.tsx) y [`components/Navbar.tsx`](../components/Navbar.tsx):

- **Stale-While-Revalidate:** las pantallas leen `obtenerCache(clave)` al inicializarse. Si existen datos previos, se muestran al instante (`cargando = false`) mientras se refrescan en segundo plano.
- **Skeleton Screens:** en la primera carga sin caché se mantiene fija toda la estructura (barras, buscadores, cabeceras) y se muestran `<SkeletonFilasTabla />` o `<SkeletonListaCompacta />`.
- **Barra de progreso global:** todas las consultas y mutaciones se envuelven en `iniciarCargaGlobal()` / `finalizarCargaGlobal()` dentro de `try / finally`, activando la barra superior del `Navbar`.
- **Invalidación automática:** al crear, editar, validar o eliminar registros se ejecuta `invalidarCache(...)` sobre las claves afectadas (`'pedidos_recientes'`, `'operaciones*'`, `'operacion_<id>'`, `'movimientos_reporte'`, `'productos'`, `'ajustes'`, `'historial_precios'`, `'perfiles'`, `'whatsapp_estado'`).
