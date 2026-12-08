export interface ItemNotificacionWA {
  nombre: string;
  codigo?: string;
  cantidad: number;
  unidad?: string;
  precio?: number;
}

export async function notificarStaffPorWhatsApp(params: {
  evento: 'NUEVO_PEDIDO' | 'PEDIDO_ENTREGADO' | 'ORDEN_EN_CURSO';
  folio: string;
  tipo: 'ENTRADA' | 'SALIDA';
  cliente: string;
  items: ItemNotificacionWA[];
  total?: number;
  nota?: string;
  entregadoPor?: string;
  recibidoPor?: string;
}) {
  try {
    await fetch('/api/whatsapp/notificar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
  } catch (err) {
    // Nunca bloquea la operación del usuario si falla la red
    console.error('No se pudo enviar la notificación interna de WhatsApp:', err);
  }
}