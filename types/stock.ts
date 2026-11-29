export interface Perfil {
  id: string;
  email: string;
  nombre: string;
  rol: 'admin' | 'almacenista';
}

export interface Producto {
  id: number;
  codigo_barras: string; // Ej. ROB-01-001
  categoria: string;     // Ej. 01 INSUMOS, 11 CERVEZAS
  nombre: string;
  descripcion?: string;
  unidad_medida: string; // kg, L, pza, paq. 500s, o 'Sin asignar'
  proveedor: string;
  costo: number;
  precio_est33: number;  // Tarifa sucursales Estación 33
  precio_otros: number;  // Tarifa clientes externos
  precio_venta?: number; // Compatibilidad con vistas previas
  stock_actual: number;
  stock_minimo: number;
}

export interface Transferencia {
  id: number;
  folio: string;
  tipo: 'ENTRADA' | 'SALIDA';
  tipo_cliente?: 'ESTACION_33' | 'EXTERNO';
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
  costo_unitario: number;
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