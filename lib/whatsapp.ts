export interface ItemNotificacionWA {
  nombre: string;
  codigo?: string;
  cantidad: number;
  unidad?: string;
  precio?: number;
}

export function generarLinkWhatsAppPedido({
  telefonoDestino,
  folio,
  tipo,
  cliente,
  items,
  total,
  nota,
}: {
  telefonoDestino?: string;
  folio: string;
  tipo: 'ENTRADA' | 'SALIDA';
  cliente: string;
  items: ItemNotificacionWA[];
  total?: number;
  nota?: string;
}) {
  const numeroLimpio = (
    telefonoDestino ||
    process.env.NEXT_PUBLIC_WHATSAPP_ALMACEN ||
    ''
  ).replace(/\D/g, '');

  const encabezado =
    tipo === 'SALIDA'
      ? `📦 *NUEVO PEDIDO / ORDEN DE ENTREGA EN CURSO*`
      : `📥 *NUEVA RECEPCIÓN DE MERCANCÍA EN CURSO*`;

  const listaProductos = items
    .map((it) => {
      const precioTxt = it.precio && it.precio > 0 ? ` — $${(it.precio * it.cantidad).toFixed(2)}` : '';
      return `• ${it.cantidad} ${it.unidad || 'pza'} | ${it.codigo ? `[${it.codigo}] ` : ''}${it.nombre}${precioTxt}`;
    })
    .join('\n');

  const lineasMensaje = [
    encabezado,
    `*Folio:* ${folio}`,
    `*Cliente / Origen:* ${cliente || 'Sin especificar'}`,
    '',
    '*Detalle del pedido:*',
    listaProductos,
    total && total > 0 ? `\n*Total estimado:* $${total.toFixed(2)}` : '',
    nota ? `*Nota:* ${nota}` : '',
    '',
    '_Enviado desde Sistema de Inventario Grupo Robles_',
  ].filter(Boolean);

  const textoCodificado = encodeURIComponent(lineasMensaje.join('\n'));
  return numeroLimpio
    ? `https://wa.me/${numeroLimpio}?text=${textoCodificado}`
    : `https://wa.me/?text=${textoCodificado}`;
}

export function notificarPorWhatsApp(params: Parameters<typeof generarLinkWhatsAppPedido>[0]) {
  const url = generarLinkWhatsAppPedido(params);
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  return url;
}