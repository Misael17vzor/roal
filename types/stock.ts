export interface Perfil {
  id: string;
  email: string;
  nombre: string;
  rol: 'admin' | 'almacenista';
}

export interface Producto {
  id: number;
  codigo_barras: string;
  nombre: string;
  descripcion: string;
  unidad_medida: string;
  costo: number;
  precio_venta: number;
  stock_actual: number;
  stock_minimo: number;
}

export interface Transferencia {
  id: number;
  folio: string;
  tipo: 'ENTRADA' | 'SALIDA';
  contacto: string;
  fecha_programada: string;
  documento_origen: string;
  estado: 'Borrador' | 'Disponible' | 'Hecho' | 'Cancelado';
  nota: string;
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
  productos?: {
    nombre: string;
    unidad_medida: string;
    codigo_barras: string;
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