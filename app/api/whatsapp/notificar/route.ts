import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

interface ItemNotificacion {
  nombre: string;
  codigo?: string;
  cantidad: number;
  unidad?: string;
  precio?: number;
}

function normalizarTelefonoMX(tel: string): string {
  const soloDigitos = tel.replace(/\D/g, '');
  if (!soloDigitos) return '';
  if (soloDigitos.length === 10) return `521${soloDigitos}`;
  if (soloDigitos.length === 12 && soloDigitos.startsWith('52') && !soloDigitos.startsWith('521')) {
    return `521${soloDigitos.slice(2)}`;
  }
  return soloDigitos;
}

async function enviarMensajeWhatsApp(telefonoDestino: string, texto: string) {
  const waToken = process.env.WHATSAPP_CLOUD_TOKEN;
  const waPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;

  // OPCIÓN A: WhatsApp Cloud API Oficial (Meta)
  if (waToken && waPhoneId) {
    const res = await fetch(`https://graph.facebook.com/v21.0/${waPhoneId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${waToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: telefonoDestino,
        type: 'text',
        text: { body: texto },
      }),
    });

    if (!res.ok) {
      const errData = await res.text();
      console.error(`Error Meta WhatsApp hacia ${telefonoDestino}:`, errData);
    }
    return;
  }

  // OPCIÓN B (Respaldo rápido): Webhook / Gateway externo si lo configuras en .env.local
  const customWebhook = process.env.WHATSAPP_WEBHOOK_URL;
  if (customWebhook) {
    await fetch(customWebhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: telefonoDestino, message: texto }),
    });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const {
      evento, // 'NUEVO_PEDIDO' | 'PEDIDO_ENTREGADO' | 'ORDEN_EN_CURSO'
      folio,
      tipo,
      cliente,
      items = [],
      total,
      nota,
      entregadoPor,
      recibidoPor,
    }: {
      evento: 'NUEVO_PEDIDO' | 'PEDIDO_ENTREGADO' | 'ORDEN_EN_CURSO';
      folio: string;
      tipo: 'ENTRADA' | 'SALIDA';
      cliente: string;
      items: ItemNotificacion[];
      total?: number;
      nota?: string;
      entregadoPor?: string;
      recibidoPor?: string;
    } = body;

    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!serviceRoleKey) {
      return NextResponse.json({ ok: false, error: 'Falta SUPABASE_SERVICE_ROLE_KEY' }, { status: 500 });
    }

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      serviceRoleKey,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    // 1. Obtener teléfonos de todos los Administradores y Almacenistas desde la BD
    const { data: staff } = await supabaseAdmin
      .from('perfiles')
      .select('nombre, rol, telefono')
      .in('rol', ['admin', 'almacenista']);

    const destinatarios = new Set<string>();

    (staff || []).forEach((u) => {
      if (u.telefono) {
        const num = normalizarTelefonoMX(u.telefono);
        if (num) destinatarios.add(num);
      }
    });

    // Agregar números fijos de respaldo desde .env.local si existen (separados por coma)
    const envNums = (process.env.WHATSAPP_STAFF_NUMBERS || '').split(',');
    envNums.forEach((n) => {
      const num = normalizarTelefonoMX(n);
      if (num) destinatarios.add(num);
    });

    if (destinatarios.size === 0) {
      return NextResponse.json({ ok: true, aviso: 'Sin teléfonos de admin/almacenista configurados' });
    }

    // 2. Armar el texto según el evento
    let encabezado = '📦 *PEDIDO EN CURSO*';
    if (evento === 'NUEVO_PEDIDO') {
      encabezado = '🛒 *NUEVO PEDIDO RECIBIDO*';
    } else if (evento === 'PEDIDO_ENTREGADO') {
      encabezado = '✅ *PEDIDO ENTREGADO Y VALIDADO*';
    } else if (tipo === 'ENTRADA') {
      encabezado = '📥 *RECEPCIÓN DE MERCANCÍA EN CURSO*';
    }

    const detalleProductos = items
      .map((it) => {
        const sub = it.precio && it.precio > 0 ? ` — $${(it.precio * it.cantidad).toFixed(2)}` : '';
        return `• ${it.cantidad} ${it.unidad || 'pza'} | ${it.codigo ? `[${it.codigo}] ` : ''}${it.nombre}${sub}`;
      })
      .join('\n');

    const lineas = [
      encabezado,
      `*Folio:* ${folio}`,
      `*Cliente / Sucursal:* ${cliente || 'Sin especificar'}`,
      '',
      '*Productos:*',
      detalleProductos,
      total && total > 0 ? `\n*Total:* $${Number(total).toFixed(2)}` : '',
      evento === 'PEDIDO_ENTREGADO' && entregadoPor ? `*Entregó:* ${entregadoPor}` : '',
      evento === 'PEDIDO_ENTREGADO' && recibidoPor ? `*Recibió:* ${recibidoPor}` : '',
      nota ? `*Nota:* ${nota}` : '',
    ].filter(Boolean);

    const mensajeFinal = lineas.join('\n');

    // 3. Enviar en paralelo a Admin y Almacenista
    await Promise.all(
      Array.from(destinatarios).map((telefono) => enviarMensajeWhatsApp(telefono, mensajeFinal))
    );

    return NextResponse.json({ ok: true, enviados: destinatarios.size });
  } catch (err: unknown) {
    console.error('Error en /api/whatsapp/notificar:', err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Error interno' },
      { status: 500 }
    );
  }
}