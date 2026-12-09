import { supabase } from '../lib/supabase';
import {
  AjusteInventario,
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

export const inventarioService = {
  // === SESIÓN Y PERFILES ===
  async obtenerSesionYPerfil() {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user) return { user: null, perfil: null };

    const { data: perfil } = await supabase
      .from('perfiles')
      .select('*')
      .eq('id', session.user.id)
      .single();

    return { user: session.user, perfil: perfil as Perfil | null };
  },

  async listarPerfiles(): Promise<Perfil[]> {
    const { data } = await supabase
      .from('perfiles')
      .select('*')
      .order('created_at', { ascending: true });
    return (data as Perfil[]) || [];
  },

  async actualizarRol(id: string, rol: RolUsuario) {
    return supabase.from('perfiles').update({ rol }).eq('id', id);
  },

  // === PRODUCTOS ===
  async listarProductos(): Promise<Producto[]> {
    const { data } = await supabase
      .from('productos')
      .select('*')
      .eq('activo', true)
      .order('id', { ascending: true });
    return (data as Producto[]) || [];
  },

  async guardarProducto(payload: Partial<Producto>, id?: number) {
    const { perfil } = await this.obtenerSesionYPerfil();
    const { stock_actual: _stockActual, ...sinStock } = payload;
    void _stockActual;

    let payloadSeguro: Partial<Producto> = { ...sinStock };

    if (perfil?.rol !== 'admin') {
      const {
        costo: _costo,
        precio_est33: _precio33,
        precio_otros: _precioOtros,
        precio_venta: _precioVenta,
        ...resto
      } = payloadSeguro;
      void _costo;
      void _precio33;
      void _precioOtros;
      void _precioVenta;
      payloadSeguro = resto;
    }

    if (id) return supabase.from('productos').update(payloadSeguro).eq('id', id);
    return supabase.from('productos').insert([{ ...payloadSeguro, stock_actual: 0 }]);
  },

  async eliminarProducto(id: number) {
    return supabase.from('productos').delete().eq('id', id);
  },

  // === TRANSFERENCIAS (RECEPCIONES Y ENTREGAS) ===
  async listarTransferencias(tipo?: 'ENTRADA' | 'SALIDA'): Promise<Transferencia[]> {
    let query = supabase.from('transferencias').select('*').order('id', { ascending: false });
    if (tipo) query = query.eq('tipo', tipo);
    const { data } = await query;
    return (data as Transferencia[]) || [];
  },

  async crearTransferencia(tipo: 'ENTRADA' | 'SALIDA', usuarioEmail: string, autorNombre: string) {
    const existentes = await this.listarTransferencias(tipo);
    const prefijo = tipo === 'ENTRADA' ? 'WH/IN/' : 'WH/OUT/';
    const folio = `${prefijo}${String(existentes.length + 1).padStart(5, '0')}`;

    const { data, error } = await supabase
      .from('transferencias')
      .insert([
        {
          folio,
          tipo,
          tipo_cliente: 'ESTACION_33',
          contacto: '',
          telefono_contacto: '',
          fecha_programada: new Date().toISOString(),
          documento_origen: '',
          estado: 'Borrador',
          nota: '',
          usuario_email: usuarioEmail,
          firma_entrega_nombre: '',
          firma_entrega_data: '',
          firma_recibe_nombre: '',
          firma_recibe_data: '',
        },
      ])
      .select()
      .single();

    if (data) {
      await this.agregarMensaje(data.id, autorNombre, 'Transferencia creada', false);
    }
    return { data: data as Transferencia | null, error };
  },

  async obtenerTransferenciaPorId(id: number) {
    const { data: transferencia } = await supabase
      .from('transferencias')
      .select('*')
      .eq('id', id)
      .single();
    const { data: lineas } = await supabase
      .from('transferencia_lineas')
      .select('*, productos(nombre, unidad_medida, codigo_barras, costo, precio_est33, precio_otros)')
      .eq('transferencia_id', id)
      .order('id', { ascending: true });
    const { data: mensajes } = await supabase
      .from('transferencia_mensajes')
      .select('*')
      .eq('transferencia_id', id)
      .order('created_at', { ascending: false });

    return {
      transferencia: transferencia as Transferencia | null,
      lineas: (lineas as LineaTransferencia[]) || [],
      mensajes: (mensajes as MensajeChatter[]) || [],
    };
  },

  async actualizarTransferencia(id: number, datos: Partial<Transferencia>) {
    return supabase.from('transferencias').update(datos).eq('id', id).select().single();
  },

  async agregarLinea(
    transferenciaId: number,
    productoId: number,
    demanda: number,
    cantidadReal?: number,
    costoUnitario = 0,
    precioUnitario = 0
  ) {
    return supabase.from('transferencia_lineas').insert([
      {
        transferencia_id: transferenciaId,
        producto_id: productoId,
        demanda,
        cantidad_real: cantidadReal ?? demanda,
        costo_unitario: costoUnitario,
        precio_unitario: precioUnitario,
      },
    ]);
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
    return supabase.from('transferencia_lineas').update(datos).eq('id', lineaId);
  },

  async actualizarCantidadLinea(lineaId: number, cantidadReal: number) {
    return supabase
      .from('transferencia_lineas')
      .update({ cantidad_real: cantidadReal })
      .eq('id', lineaId);
  },

  async eliminarLinea(lineaId: number) {
    return supabase.from('transferencia_lineas').delete().eq('id', lineaId);
  },

  async agregarMensaje(
    transferenciaId: number,
    autor: string,
    mensaje: string,
    esNotaInterna: boolean
  ) {
    return supabase.from('transferencia_mensajes').insert([
      {
        transferencia_id: transferenciaId,
        autor,
        mensaje,
        es_nota_interna: esNotaInterna,
      },
    ]);
  },

  // === ARITMÉTICA DE INVENTARIO DESDE CÓDIGO ===
  async aplicarMovimientoStock(
    tipo: 'ENTRADA' | 'SALIDA',
    items: { producto_id: number; cantidad: number; costo_unitario?: number }[]
  ) {
    const productosActuales = await this.listarProductos();

    const acumuladoPorProducto = new Map<number, { cantidad: number; ultimoCosto?: number }>();
    for (const item of items) {
      const prev = acumuladoPorProducto.get(item.producto_id) || { cantidad: 0 };
      acumuladoPorProducto.set(item.producto_id, {
        cantidad: prev.cantidad + Number(item.cantidad || 0),
        ultimoCosto: item.costo_unitario !== undefined ? item.costo_unitario : prev.ultimoCosto,
      });
    }

    const itemsAgrupados = Array.from(acumuladoPorProducto.entries()).map(
      ([producto_id, info]) => ({
        producto_id,
        cantidad: info.cantidad,
        costo_unitario: info.ultimoCosto,
      })
    );

    // Intentar primero el RPC transaccional en PostgreSQL (permite validar entregas/recepciones a almacenistas con RLS estricto)
    const { error: rpcError } = await supabase.rpc('aplicar_movimiento_stock_roal', {
      p_tipo: tipo,
      p_items: itemsAgrupados,
    });

    if (!rpcError) {
      return { error: null };
    }

    const esRpcNoDisponible =
      rpcError.code === 'PGRST202' ||
      rpcError.message?.toLowerCase().includes('could not find the function');

    if (!esRpcNoDisponible) {
      return { error: rpcError };
    }

    if (tipo === 'SALIDA') {
      for (const [productoId, info] of acumuladoPorProducto.entries()) {
        const prod = productosActuales.find((p) => p.id === productoId);
        if (!prod) continue;
        if (Number(prod.stock_actual || 0) < info.cantidad) {
          return {
            error: new Error(
              `Stock insuficiente para "${prod.nombre}". Disponible: ${prod.stock_actual} ${prod.unidad_medida}, intentando entregar: ${info.cantidad}.`
            ),
          };
        }
      }
    }

    for (const [productoId, info] of acumuladoPorProducto.entries()) {
      const prod = productosActuales.find((p) => p.id === productoId);
      if (!prod) continue;

      const delta = tipo === 'ENTRADA' ? info.cantidad : -info.cantidad;
      const nuevoStock = Number((Number(prod.stock_actual || 0) + delta).toFixed(4));

      const payloadActualizar: Partial<Producto> = { stock_actual: nuevoStock };

      if (tipo === 'ENTRADA' && info.ultimoCosto !== undefined && info.ultimoCosto > 0) {
        payloadActualizar.costo = info.ultimoCosto;
      }

      const { error } = await supabase
        .from('productos')
        .update(payloadActualizar)
        .eq('id', prod.id);
      if (error) return { error };
    }
    return { error: null };
  },

  // === REPORTES Y EXISTENCIAS ===
  async listarLineasPendientes() {
    const { data, error } = await supabase
      .from('transferencia_lineas')
      .select('producto_id, demanda, cantidad_real, transferencias!inner(tipo, estado)')
      .in('transferencias.estado', ['Borrador', 'Disponible']);

    if (error) {
      console.error('Error al consultar líneas pendientes:', error.message);
      return [];
    }

    return (data || []) as unknown as {
      producto_id: number;
      demanda: number;
      cantidad_real: number;
      transferencias: { tipo: 'ENTRADA' | 'SALIDA'; estado: string };
    }[];
  },

  // === HISTORIAL DE PRECIOS ===
  async listarHistorialPrecios(productoId?: number) {
    let query = supabase
      .from('productos_historial_precios')
      .select('*, productos(nombre, codigo_barras, unidad_medida, categoria)')
      .order('created_at', { ascending: false })
      .limit(300);

    if (productoId) {
      query = query.eq('producto_id', productoId);
    }

    const { data, error } = await query;
    if (error) {
      console.error('Error al listar historial de precios:', error.message);
      return [];
    }
    return data || [];
  },

  // === AJUSTES DE INVENTARIO (SOLO ADMIN) ===
  async listarAjustesInventario(): Promise<{ data: AjusteInventario[]; error: string | null }> {
    const { data, error } = await supabase
      .from('ajustes_inventario')
      .select('*, ajuste_inventario_lineas(*, productos(nombre, codigo_barras, unidad_medida))')
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      console.error('Error al listar ajustes de inventario:', error.message);
      return { data: [], error: error.message };
    }
    return { data: (data as AjusteInventario[]) || [], error: null };
  },

  async registrarAjusteInventario(params: {
    motivo: string;
    notas: string;
    firmaBase64: string;
    lineas: InputLineaAjuste[];
  }) {
    return supabase.rpc('registrar_ajuste_inventario', {
      p_motivo: params.motivo,
      p_notas: params.notas,
      p_firma_base64: params.firmaBase64,
      p_lineas: params.lineas,
    });
  },
};

