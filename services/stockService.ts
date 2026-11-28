import { supabase } from '../lib/supabase';
import { LineaTransferencia, MensajeChatter, Perfil, Producto, Transferencia } from '../types/stock';

export const inventarioService = {
  // === SESIÓN Y PERFILES ===
  async obtenerSesionYPerfil() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return { user: null, perfil: null };

    const { data: perfil } = await supabase
      .from('perfiles')
      .select('*')
      .eq('id', session.user.id)
      .single();

    return { user: session.user, perfil: perfil as Perfil | null };
  },

  async listarPerfiles(): Promise<Perfil[]> {
    const { data } = await supabase.from('perfiles').select('*').order('created_at', { ascending: true });
    return (data as Perfil[]) || [];
  },

  async actualizarRol(id: string, rol: 'admin' | 'almacenista') {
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
    if (id) return supabase.from('productos').update(payload).eq('id', id);
    return supabase.from('productos').insert([payload]);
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
      .insert([{
        folio,
        tipo,
        contacto: '',
        fecha_programada: new Date().toISOString(),
        documento_origen: '',
        estado: 'Borrador',
        nota: '',
        usuario_email: usuarioEmail,
      }])
      .select()
      .single();

    if (data) {
      await this.agregarMensaje(data.id, autorNombre, 'Transferir creado', false);
    }
    return { data: data as Transferencia | null, error };
  },

  async obtenerTransferenciaPorId(id: number) {
    const { data: transferencia } = await supabase.from('transferencias').select('*').eq('id', id).single();
    const { data: lineas } = await supabase
      .from('transferencia_lineas')
      .select('*, productos(nombre, unidad_medida, codigo_barras)')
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

  async agregarLinea(transferenciaId: number, productoId: number, demanda: number) {
    return supabase.from('transferencia_lineas').insert([{
      transferencia_id: transferenciaId,
      producto_id: productoId,
      demanda,
    }]);
  },

  async eliminarLinea(lineaId: number) {
    return supabase.from('transferencia_lineas').delete().eq('id', lineaId);
  },

  async agregarMensaje(transferenciaId: number, autor: string, mensaje: string, esNotaInterna: boolean) {
    return supabase.from('transferencia_mensajes').insert([{
      transferencia_id: transferenciaId,
      autor,
      mensaje,
      es_nota_interna: esNotaInterna,
    }]);
  },
};