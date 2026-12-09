export type RolUsuario = 'admin' | 'almacenista' | 'estacion33' | 'comprador';

export interface Perfil {
  id: string;
  email: string;
  nombre: string;
  usuario?: string;
  telefono?: string;
  rol: RolUsuario;
}

export interface Producto {
  id: number;
  codigo_barras: string;
  categoria: string;
  nombre: string;
  descripcion?: string;
  unidad_medida: string;
  proveedor: string;
  costo: number;
  precio_est33: number;
  precio_otros: number;
  precio_venta?: number;
  stock_actual: number;
  stock_minimo: number;
}

export interface Transferencia {
  id: number;
  folio: string;
  tipo: 'ENTRADA' | 'SALIDA' | 'AJUSTE';
  tipo_cliente?: 'ESTACION_33' | 'EXTERNO';
  contacto: string;
  telefono_contacto?: string;
  fecha_programada: string;
  documento_origen: string;
  estado: 'Borrador' | 'Disponible' | 'Hecho' | 'Cancelado';
  nota: string;
  usuario_id?: string;
  usuario_email: string;
  firma_entrega_nombre?: string;
  firma_entrega_data?: string;
  firma_recibe_nombre?: string;
  firma_recibe_data?: string;
  created_at: string;
}

export interface LineaTransferencia {
  id: number;
  transferencia_id: number;
  producto_id: number;
  demanda: number;
  cantidad_real: number;
  costo_unitario?: number;
  precio_unitario?: number;
  productos?: {
    nombre: string;
    unidad_medida: string;
    codigo_barras: string;
    costo?: number;
    categoria?: string;
    precio_est33?: number;
    precio_otros?: number;
  };
}

export interface MensajeChatter {
  id: number;
  transferencia_id: number;
  autor: string;
  mensaje: string;
  es_nota_interna: boolean;
  created_at: string;
}

export interface HistorialPrecio {
  id: number;
  producto_id: number;
  costo_anterior: number | null;
  costo_nuevo: number;
  precio_otros_anterior: number | null;
  precio_otros_nuevo: number;
  precio_est33_anterior: number | null;
  precio_est33_nuevo: number;
  motivo: string;
  usuario_email: string;
  created_at: string;
  productos?: {
    nombre: string;
    codigo_barras: string;
    unidad_medida: string;
    categoria?: string;
  };
}

export interface InputLineaAjuste {
  producto_id: number;
  stock_contado: number;
}

export interface AjusteInventarioLinea {
  id: number;
  ajuste_id: number;
  producto_id: number;
  stock_teorico: number;
  stock_contado: number;
  diferencia: number;
  productos?: {
    nombre: string;
    codigo_barras: string;
    unidad_medida: string;
  };
}

export interface AjusteInventario {
  id: number;
  folio: string;
  motivo: string;
  notas: string;
  usuario_id?: string;
  usuario_nombre: string;
  usuario_email: string;
  firma_base64: string;
  created_at: string;
  ajuste_inventario_lineas?: AjusteInventarioLinea[];
}