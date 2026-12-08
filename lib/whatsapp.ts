export interface ItemNotificacionWA {
  nombre: string;
  codigo?: string;
  cantidad: number;
  unidad?: string;
  precio?: number;
}

export interface ResultadoEnvioWA {
  telefono: string;
  fuentes?: string[];
  ok: boolean;
  messageId?: string;
  error?: string;
  errorCode?: number;
}

export interface RespuestaNotificacionWA {
  ok: boolean;
  enviados?: number;
  fallidos?: number;
  totalDestinatarios?: number;
  resultados?: ResultadoEnvioWA[];
  aviso?: string;
  error?: string;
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
}): Promise<RespuestaNotificacionWA | null> {
  try {
    const res = await fetch('/api/whatsapp/notificar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });

    const data: RespuestaNotificacionWA | null = await res.json().catch(() => null);
    if (!res.ok || (data && data.fallidos && data.fallidos > 0)) {
      console.warn('Aviso al enviar notificación interna de WhatsApp:', data);
    }
    return data;
  } catch (err) {
    // Nunca bloquea la operación del usuario si falla la red
    console.error('No se pudo enviar la notificación interna de WhatsApp:', err);
    return null;
  }
}
