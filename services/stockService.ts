import { apiFetch, guardarToken, limpiarToken, obtenerToken } from '../lib/apiClient';
import type { RespuestaNotificacionWA } from '../lib/whatsapp';
import {
  AjusteInventario,
  HistorialPrecio,
  InputLineaAjuste,
  LineaTransferencia,
  MensajeChatter,
  Perfil,
  Producto,
  RolUsuario,
  Transferencia,
} from '../types/stock';

export const CATEGORIAS_ROBLES = [
  '01 INSUMOS',
  '02 EMBUTIDOS',
  '03 PAPAS',
  '04 PROTEINAS',
  '05 VEGETALES',
  '06 SALSAS',
  '07 DULCES',
  '08 DESECHABLES',
  '09 CAJAS',
  '10 PROCESADO',
  '11 CERVEZAS',
  '12 LICORES Y VINOS',
  '13 FRUTAS Y COMPLEMENTOS DE BARRA',
] as const;

export const UNIDADES_MEDIDA_ROBLES = [
  'Pza',
  'Kg',
  'gr',
  'L',
  'ml',
  'Caja',
  'Paquete',
  'Costal',
  'Cubeta',
  'Bote',
  'Bolsa',
  'Rollo',
] as const;

export interface UsuarioSesionSimple {
  id: string;
  email: string;
}

export interface MovimientoReporteRaw {
  id: number;
  transferencia_id: number;
  producto_id: number;
  demanda: number;
  cantidad_real: number;
  costo_unitario: number;
  precio_unitario: number;
  productos?: {
    nombre: string;
    codigo_barras: string;
    categoria?: string;
    unidad_medida: string;
    costo?: number;
    precio_est33?: number;
    precio_otros?: number;
  };
  transferencias: {
    id: number;
    folio: string;
    tipo: 'ENTRADA' | 'SALIDA' | 'AJUSTE';
    tipo_cliente?: 'ESTACION_33' | 'EXTERNO';
    contacto?: string;
    estado: string;
    fecha_programada: string;
    created_at: string;
  };
}

export interface EstadoWhatsAppConfig {
  configurado: boolean;
  apiVersion: string;
  phoneNumberId: string | null;
  destinatarios: { telefono: string; fuentes: string[] }[];
}

export const inventarioService = {
  // === AUTENTICACIÓN Y SESIÓN ===
  async iniciarSesion(email: string, password: string) {
    const res = await apiFetch<{ ok: boolean; token: string; perfil: Perfil }>(
      '/auth.php?action=login',
      {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      }
    );

    if (!res.ok || !res.data?.token) {
      return {
        perfil: null as Perfil | null,
        error: new Error(res.error || 'No se pudo iniciar sesión.'),
      };
    }

    guardarToken(res.data.token);
    return { perfil: res.data.perfil, error: null as Error | null };
  },

  async registrarUsuario(email: string, password: string, nombre: string) {
    const res = await apiFetch<{ ok: boolean; token: string; perfil: Perfil }>(
      '/auth.php?action=register',
      {
        method: 'POST',
        body: JSON.stringify({ email, password, nombre }),
      }
    );

    if (!res.ok || !res.data?.token) {
      return {
        perfil: null as Perfil | null,
        error: new Error(res.error || 'No se pudo registrar el usuario.'),
      };
    }

    guardarToken(res.data.token);
    return { perfil: res.data.perfil, error: null as Error | null };
  },

  async cerrarSesion() {
    limpiarToken();
  },

  // === SESIÓN Y PERFILES ===
  async obtenerSesionYPerfil(): Promise<{
    user: UsuarioSesionSimple | null;
    perfil: Perfil | null;
  }> {
    if (!obtenerToken()) {
      return { user: null, perfil: null };
    }

    const res = await apiFetch<{ ok: boolean; perfil: Perfil }>('/auth.php?action=me');
    if (!res.ok || !res.data?.perfil) {
      return { user: null, perfil: null };
    }

    const perfil = res.data.perfil;
    return {
      user: { id: perfil.id, email: perfil.email },
      perfil,
    };
  },

  async listarPerfiles(): Promise<Perfil[]> {
    const res = await apiFetch<{ ok: boolean; usuarios: Perfil[] }>('/auth.php?action=usuarios');
    if (!res.ok || !res.data?.usuarios) return [];
    return res.data.usuarios;
  },

  async actualizarRol(id: string, rol: RolUsuario) {
    const res = await apiFetch('/auth.php?action=usuarios', {
      method: 'PUT',
      body: JSON.stringify({ id, rol }),
    });
    return { error: res.ok ? null : new Error(res.error || 'Error al actualizar rol') };
  },

  async guardarUsuarioAdmin(
    datos: {
      id?: string | null;
      nombre: string;
      usuario: string;
      email: string;
      telefono: string;
      password?: string;
      rol: RolUsuario;
    }
  ) {
    const esEdicion = Boolean(datos.id);
    const res = await apiFetch('/auth.php?action=usuarios', {
      method: esEdicion ? 'PUT' : 'POST',
      body: JSON.stringify(datos),
    });
    return {
      ok: res.ok,
      error: res.ok ? null : new Error(res.error || 'Error al guardar usuario.'),
    };
  },

  async eliminarUsuarioAdmin(id: string) {
    const res = await apiFetch(`/auth.php?action=usuarios&id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    return {
      ok: res.ok,
      error: res.ok ? null : new Error(res.error || 'Error al eliminar usuario.'),
    };
  },

  // === PRODUCTOS ===
  async listarProductos(): Promise<Producto[]> {
    const res = await apiFetch<{ ok: boolean; productos: Producto[] }>('/productos.php');
    if (!res.ok || !res.data?.productos) return [];
    return res.data.productos;
  },

  async guardarProducto(payload: Partial<Producto>, id?: number) {
    const { stock_actual: _stockActual, ...sinStock } = payload;
    void _stockActual;

    const endpoint = id ? `/productos.php?id=${id}` : '/productos.php';
    const res = await apiFetch<{ ok: boolean; producto?: Producto }>(endpoint, {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(id ? { ...sinStock, id } : sinStock),
    });

    return {
      data: res.data?.producto ?? null,
      error: res.ok ? null : new Error(res.error || 'No se pudo guardar el producto.'),
    };
  },

  async eliminarProducto(id: number) {
    const res = await apiFetch(`/productos.php?id=${id}`, {
      method: 'DELETE',
    });
    return {
      error: res.ok ? null : new Error(res.error || 'No se pudo eliminar el producto.'),
    };
  },

  // === TRANSFERENCIAS (RECEPCIONES, ENTREGAS Y PEDIDOS) ===
  async listarTransferencias(
    tipo?: 'ENTRADA' | 'SALIDA' | 'AJUSTE',
    limit?: number
  ): Promise<Transferencia[]> {
    const qs = new URLSearchParams();
    if (tipo) qs.set('tipo', tipo);
    if (limit) qs.set('limit', String(limit));
    const sufijo = qs.toString() ? `?${qs.toString()}` : '';

    const res = await apiFetch<{ ok: boolean; transferencias: Transferencia[] }>(
      `/operaciones.php${sufijo}`
    );
    if (!res.ok || !res.data?.transferencias) return [];
    return res.data.transferencias;
  },

  async crearTransferencia(tipo: 'ENTRADA' | 'SALIDA', _usuarioEmail: string, autorNombre: string) {
    void _usuarioEmail;
    const res = await apiFetch<{ ok: boolean; transferencia: Transferencia | null }>(
      '/operaciones.php',
      {
        method: 'POST',
        body: JSON.stringify({
          tipo,
          tipo_cliente: 'ESTACION_33',
          estado: 'Borrador',
          fecha_programada: new Date().toISOString(),
          mensaje_inicial: `Transferencia creada por ${autorNombre}`,
        }),
      }
    );

    return {
      data: res.data?.transferencia ?? null,
      error: res.ok ? null : new Error(res.error || 'No se pudo crear la transferencia.'),
    };
  },

  async crearPedidoConLineas(params: {
    tipo_cliente: 'ESTACION_33' | 'EXTERNO';
    contacto: string;
    telefono_contacto: string;
    fecha_programada: string;
    documento_origen: string;
    nota: string;
    mensaje_inicial: string;
    lineas: {
      producto_id: number;
      demanda: number;
      cantidad_real: number;
      precio_unitario: number;
    }[];
  }) {
    const res = await apiFetch<{ ok: boolean; transferencia: Transferencia | null; folio?: string }>(
      '/operaciones.php',
      {
        method: 'POST',
        body: JSON.stringify({
          tipo: 'SALIDA',
          estado: 'Disponible',
          ...params,
        }),
      }
    );

    return {
      data: res.data?.transferencia ?? null,
      error: res.ok ? null : new Error(res.error || 'No se pudo registrar el pedido.'),
    };
  },

  async obtenerTransferenciaPorId(id: number) {
    const res = await apiFetch<{
      ok: boolean;
      transferencia: Transferencia | null;
      lineas: LineaTransferencia[];
      mensajes: MensajeChatter[];
    }>(`/operaciones.php?id=${id}`);

    if (!res.ok || !res.data) {
      return {
        transferencia: null as Transferencia | null,
        lineas: [] as LineaTransferencia[],
        mensajes: [] as MensajeChatter[],
      };
    }

    return {
      transferencia: res.data.transferencia ?? null,
      lineas: res.data.lineas || [],
      mensajes: res.data.mensajes || [],
    };
  },

  async actualizarTransferencia(id: number, datos: Partial<Transferencia>) {
    const res = await apiFetch<{ ok: boolean; transferencia: Transferencia | null }>(
      '/operaciones.php',
      {
        method: 'PUT',
        body: JSON.stringify({ ...datos, id }),
      }
    );

    return {
      data: res.data?.transferencia ?? null,
      error: res.ok ? null : new Error(res.error || 'No se pudo actualizar la transferencia.'),
    };
  },

  async agregarLinea(
    transferenciaId: number,
    productoId: number,
    demanda: number,
    cantidadReal?: number,
    costoUnitario = 0,
    precioUnitario = 0
  ) {
    const res = await apiFetch('/operaciones.php?action=linea', {
      method: 'POST',
      body: JSON.stringify({
        transferencia_id: transferenciaId,
        producto_id: productoId,
        demanda,
        cantidad_real: cantidadReal ?? demanda,
        costo_unitario: costoUnitario,
        precio_unitario: precioUnitario,
      }),
    });

    return {
      error: res.ok ? null : new Error(res.error || 'No se pudo agregar la línea.'),
    };
  },

  async actualizarLinea(
    lineaId: number,
    datos: {
      producto_id?: number;
      demanda?: number;
      cantidad_real?: number;
      costo_unitario?: number;
      precio_unitario?: number;
    }
  ) {
    const res = await apiFetch('/operaciones.php?action=linea', {
      method: 'PUT',
      body: JSON.stringify({ linea_id: lineaId, ...datos }),
    });

    return {
      error: res.ok ? null : new Error(res.error || 'No se pudo actualizar la línea.'),
    };
  },

  async actualizarCantidadLinea(lineaId: number, cantidadReal: number) {
    return this.actualizarLinea(lineaId, { cantidad_real: cantidadReal });
  },

  async eliminarLinea(lineaId: number) {
    const res = await apiFetch(`/operaciones.php?action=linea&id=${lineaId}`, {
      method: 'DELETE',
    });

    return {
      error: res.ok ? null : new Error(res.error || 'No se pudo eliminar la línea.'),
    };
  },

  async agregarMensaje(
    transferenciaId: number,
    autor: string,
    mensaje: string,
    esNotaInterna: boolean
  ) {
    const res = await apiFetch('/operaciones.php?action=mensaje', {
      method: 'POST',
      body: JSON.stringify({
        transferencia_id: transferenciaId,
        autor,
        mensaje,
        es_nota_interna: esNotaInterna,
      }),
    });

    return {
      error: res.ok ? null : new Error(res.error || 'No se pudo publicar el mensaje.'),
    };
  },

  /**
   * Mantenido por compatibilidad de firmas con la UI: en PHP 8 el movimiento atómico
   * de stock se ejecuta dentro de `PUT /api/operaciones.php` al pasar a estado `'Hecho'`.
   */
  async aplicarMovimientoStock(
    _tipo: 'ENTRADA' | 'SALIDA',
    _items: { producto_id: number; cantidad: number; costo_unitario?: number }[]
  ) {
    void _tipo;
    void _items;
    return { error: null as Error | null };
  },

  // === REPORTES Y EXISTENCIAS ===
  async listarLineasPendientes() {
    const res = await apiFetch<{
      ok: boolean;
      lineas: {
        producto_id: number;
        demanda: number;
        cantidad_real: number;
        transferencias: { tipo: 'ENTRADA' | 'SALIDA' | 'AJUSTE'; estado: string };
      }[];
    }>('/operaciones.php?action=pendientes');

    if (!res.ok || !res.data?.lineas) return [];
    return res.data.lineas;
  },

  async listarMovimientosReporte(): Promise<MovimientoReporteRaw[]> {
    const res = await apiFetch<{ ok: boolean; movimientos: MovimientoReporteRaw[] }>(
      '/reportes.php?tipo=movimientos'
    );
    if (!res.ok || !res.data?.movimientos) return [];
    return res.data.movimientos;
  },

  // === HISTORIAL DE PRECIOS ===
  async listarHistorialPrecios(productoId?: number): Promise<HistorialPrecio[]> {
    const qs = productoId ? `&producto_id=${productoId}` : '';
    const res = await apiFetch<{ ok: boolean; historial: HistorialPrecio[] }>(
      `/reportes.php?tipo=precios${qs}`
    );
    if (!res.ok || !res.data?.historial) return [];
    return res.data.historial;
  },

  // === AJUSTES DE INVENTARIO (SOLO ADMIN) ===
  async listarAjustesInventario(): Promise<{ data: AjusteInventario[]; error: string | null }> {
    const res = await apiFetch<{ ok: boolean; ajustes: AjusteInventario[] }>('/ajustes.php');
    if (!res.ok || !res.data) {
      return { data: [], error: res.error || 'No se pudo cargar el historial de ajustes.' };
    }
    return { data: res.data.ajustes || [], error: null };
  },

  async registrarAjusteInventario(params: {
    motivo: string;
    notas: string;
    firmaBase64: string;
    lineas: InputLineaAjuste[];
  }) {
    const res = await apiFetch<{ ok: boolean; folio?: string; ajuste_id?: number }>(
      '/ajustes.php',
      {
        method: 'POST',
        body: JSON.stringify(params),
      }
    );

    return {
      data: res.ok ? res.data : null,
      error: res.ok ? null : new Error(res.error || 'No se pudo registrar el ajuste.'),
    };
  },

  // === WHATSAPP (CONFIGURACIÓN Y PRUEBAS) ===
  async obtenerEstadoWhatsApp(): Promise<EstadoWhatsAppConfig | null> {
    const res = await apiFetch<{ ok: boolean } & EstadoWhatsAppConfig>('/whatsapp.php');
    if (!res.ok || !res.data) return null;
    return {
      configurado: Boolean(res.data.configurado),
      apiVersion: res.data.apiVersion || 'v25.0',
      phoneNumberId: res.data.phoneNumberId || null,
      destinatarios: res.data.destinatarios || [],
    };
  },

  async enviarPruebaWhatsApp(modoPrueba: 'text' | 'template'): Promise<RespuestaNotificacionWA> {
    const res = await apiFetch<RespuestaNotificacionWA>('/whatsapp.php', {
      method: 'POST',
      body: JSON.stringify({ evento: 'PRUEBA', modoPrueba }),
    });
    if (res.data) return res.data;
    return { ok: false, error: res.error || 'Error de red al probar WhatsApp' };
  },
};
