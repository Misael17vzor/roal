import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

interface ItemNotificacion {
  nombre: string;
  codigo?: string;
  cantidad: number;
  unidad?: string;
  precio?: number;
}

type EventoNotificacion =
  | 'NUEVO_PEDIDO'
  | 'PEDIDO_ENTREGADO'
  | 'ORDEN_EN_CURSO'
  | 'PRUEBA';

interface DestinatarioWA {
  telefono: string;
  fuentes: string[];
}

interface ResultadoEnvio {
  telefono: string;
  fuentes: string[];
  ok: boolean;
  messageId?: string;
  error?: string;
  errorCode?: number;
}

function normalizarTelefonoMX(tel: string): string {
  const soloDigitos = tel.replace(/\D/g, '');
  if (!soloDigitos) return '';
  if (soloDigitos.length === 10) return `52${soloDigitos}`;
  return soloDigitos;
}

function claveTelefonoMX(telNormalizado: string): string {
  if (telNormalizado.length === 13 && telNormalizado.startsWith('521')) {
    return telNormalizado.slice(3);
  }
  if (telNormalizado.length === 12 && telNormalizado.startsWith('52')) {
    return telNormalizado.slice(2);
  }
  return telNormalizado;
}

function alternarPrefijoMX(telNormalizado: string): string | null {
  if (telNormalizado.length === 12 && telNormalizado.startsWith('52') && !telNormalizado.startsWith('521')) {
    return `521${telNormalizado.slice(2)}`;
  }
  if (telNormalizado.length === 13 && telNormalizado.startsWith('521')) {
    return `52${telNormalizado.slice(3)}`;
  }
  return null;
}

function getSupabaseAdmin() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Falta NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
  }
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function obtenerDestinatariosStaff(): Promise<DestinatarioWA[]> {
  const mapa = new Map<string, DestinatarioWA>();

  const registrar = (rawTel: string, fuente: string) => {
    const normalizado = normalizarTelefonoMX(rawTel);
    if (!normalizado) return;
    const clave = claveTelefonoMX(normalizado);
    const existente = mapa.get(clave);

    if (existente) {
      if (!existente.fuentes.includes(fuente)) {
        existente.fuentes.push(fuente);
      }
      // Preferir formato 52XXXXXXXXXX (12 dígitos) sobre 521XXXXXXXXXX si ambos aparecen
      if (existente.telefono.startsWith('521') && normalizado.length === 12 && normalizado.startsWith('52')) {
        existente.telefono = normalizado;
      }
      return;
    }

    mapa.set(clave, { telefono: normalizado, fuentes: [fuente] });
  };

  const supabaseAdmin = getSupabaseAdmin();
  const { data: staff, error: staffError } = await supabaseAdmin
    .from('perfiles')
    .select('nombre, rol, telefono')
    .in('rol', ['admin', 'almacenista']);

  if (staffError) {
    console.error('Error consultando perfiles admin/almacenista:', staffError.message);
  }

  (staff || []).forEach((u) => {
    if (u.telefono) {
      registrar(u.telefono, `${u.nombre || 'Staff'} (${u.rol})`);
    }
  });

  const envNums = (process.env.WHATSAPP_STAFF_NUMBERS || '').split(',');
  envNums.forEach((n) => {
    if (n.trim()) {
      registrar(n, 'Lista fija (.env)');
    }
  });

  return Array.from(mapa.values());
}

async function llamarMetaWhatsApp(
  apiVersion: string,
  waPhoneId: string,
  waToken: string,
  payload: Record<string, unknown>
): Promise<{
  ok: boolean;
  messageId?: string;
  error?: string;
  errorCode?: number;
}> {
  const res = await fetch(`https://graph.facebook.com/${apiVersion}/${waPhoneId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${waToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => null);

  if (!res.ok) {
    const errObj = data?.error;
    const errorCode = typeof errObj?.code === 'number' ? errObj.code : undefined;
    const errorMsg =
      errObj?.error_user_msg ||
      errObj?.message ||
      `HTTP ${res.status} al enviar a Meta WhatsApp`;
    return { ok: false, error: errorMsg, errorCode };
  }

  const messageId = data?.messages?.[0]?.id;
  return { ok: true, messageId };
}

function construirPayloadMeta(
  telefonoDestino: string,
  texto: string,
  usarTemplateHelloWorld: boolean
): Record<string, unknown> {
  if (usarTemplateHelloWorld) {
    return {
      messaging_product: 'whatsapp',
      to: telefonoDestino,
      type: 'template',
      template: {
        name: 'hello_world',
        language: { code: 'en_US' },
      },
    };
  }

  const templateName = process.env.WHATSAPP_TEMPLATE_NAME?.trim();
  if (templateName) {
    const templateLang = process.env.WHATSAPP_TEMPLATE_LANG?.trim() || 'es_MX';
    if (templateName === 'hello_world') {
      return {
        messaging_product: 'whatsapp',
        to: telefonoDestino,
        type: 'template',
        template: {
          name: 'hello_world',
          language: { code: process.env.WHATSAPP_TEMPLATE_LANG?.trim() || 'en_US' },
        },
      };
    }

    return {
      messaging_product: 'whatsapp',
      to: telefonoDestino,
      type: 'template',
      template: {
        name: templateName,
        language: { code: templateLang },
        components: [
          {
            type: 'body',
            parameters: [{ type: 'text', text: texto.slice(0, 1024) }],
          },
        ],
      },
    };
  }

  return {
    messaging_product: 'whatsapp',
    to: telefonoDestino,
    type: 'text',
    text: { body: texto },
  };
}

async function enviarMensajeWhatsApp(
  destinatario: DestinatarioWA,
  texto: string,
  opciones?: { usarTemplateHelloWorld?: boolean }
): Promise<ResultadoEnvio> {
  const waToken = process.env.WHATSAPP_CLOUD_TOKEN?.trim();
  const waPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const apiVersion = process.env.WHATSAPP_API_VERSION?.trim() || 'v25.0';
  const usarTemplateHelloWorld = Boolean(opciones?.usarTemplateHelloWorld);

  // OPCIÓN A: WhatsApp Cloud API Oficial (Meta)
  if (waToken && waPhoneId) {
    const payload = construirPayloadMeta(destinatario.telefono, texto, usarTemplateHelloWorld);
    let resultado = await llamarMetaWhatsApp(apiVersion, waPhoneId, waToken, payload);

    // En sandbox de Meta, algunos números MX están registrados como 52XXXXXXXXXX y otros como 521XXXXXXXXXX
    if (!resultado.ok && resultado.errorCode === 131030) {
      const telefonoAlterno = alternarPrefijoMX(destinatario.telefono);
      if (telefonoAlterno) {
        const payloadAlterno = construirPayloadMeta(telefonoAlterno, texto, usarTemplateHelloWorld);
        const reintento = await llamarMetaWhatsApp(apiVersion, waPhoneId, waToken, payloadAlterno);
        if (reintento.ok) {
          return {
            telefono: telefonoAlterno,
            fuentes: destinatario.fuentes,
            ok: true,
            messageId: reintento.messageId,
          };
        }
        resultado = reintento;
      }
    }

    if (!resultado.ok) {
      console.error(
        `Error Meta WhatsApp hacia ${destinatario.telefono} (code=${resultado.errorCode ?? 'N/A'}):`,
        resultado.error
      );
    }

    return {
      telefono: destinatario.telefono,
      fuentes: destinatario.fuentes,
      ok: resultado.ok,
      messageId: resultado.messageId,
      error: resultado.error,
      errorCode: resultado.errorCode,
    };
  }

  // OPCIÓN B (Respaldo rápido): Webhook / Gateway externo si lo configuras en .env.local
  const customWebhook = process.env.WHATSAPP_WEBHOOK_URL?.trim();
  if (customWebhook) {
    const res = await fetch(customWebhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: destinatario.telefono, message: texto }),
    });
    return {
      telefono: destinatario.telefono,
      fuentes: destinatario.fuentes,
      ok: res.ok,
      error: res.ok ? undefined : `Webhook HTTP ${res.status}`,
    };
  }

  return {
    telefono: destinatario.telefono,
    fuentes: destinatario.fuentes,
    ok: false,
    error: 'Falta configurar WHATSAPP_CLOUD_TOKEN y WHATSAPP_PHONE_NUMBER_ID en .env.local',
  };
}

export async function GET() {
  try {
    const waToken = process.env.WHATSAPP_CLOUD_TOKEN?.trim();
    const waPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
    const apiVersion = process.env.WHATSAPP_API_VERSION?.trim() || 'v25.0';
    const destinatarios = await obtenerDestinatariosStaff();

    return NextResponse.json({
      ok: true,
      configurado: Boolean(waToken && waPhoneId),
      apiVersion,
      phoneNumberId: waPhoneId || null,
      destinatarios,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Error consultando configuración' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const {
      evento,
      folio = '',
      tipo = 'SALIDA',
      cliente = '',
      items = [],
      total,
      nota,
      entregadoPor,
      recibidoPor,
      modoPrueba,
    }: {
      evento: EventoNotificacion;
      folio?: string;
      tipo?: 'ENTRADA' | 'SALIDA';
      cliente?: string;
      items?: ItemNotificacion[];
      total?: number;
      nota?: string;
      entregadoPor?: string;
      recibidoPor?: string;
      modoPrueba?: 'text' | 'template';
    } = body;

    const destinatarios = await obtenerDestinatariosStaff();

    if (destinatarios.length === 0) {
      return NextResponse.json({
        ok: true,
        enviados: 0,
        fallidos: 0,
        totalDestinatarios: 0,
        resultados: [],
        aviso: 'Sin teléfonos de admin/almacenista configurados',
      });
    }

    let mensajeFinal = '';
    const usarTemplateHelloWorld = evento === 'PRUEBA' && modoPrueba === 'template';

    if (evento === 'PRUEBA') {
      mensajeFinal = [
        '🔔 *PRUEBA DE NOTIFICACIONES ROAL*',
        'Conexión activa con Meta WhatsApp Cloud API.',
        `Destinatarios configurados: ${destinatarios.map((d) => d.telefono).join(', ')}`,
      ].join('\n');
    } else {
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

      mensajeFinal = lineas.join('\n');
    }

    const resultados = await Promise.all(
      destinatarios.map((dest) =>
        enviarMensajeWhatsApp(dest, mensajeFinal, { usarTemplateHelloWorld })
      )
    );

    const enviados = resultados.filter((r) => r.ok).length;
    const fallidos = resultados.length - enviados;

    return NextResponse.json({
      ok: enviados > 0,
      enviados,
      fallidos,
      totalDestinatarios: destinatarios.length,
      resultados,
    });
  } catch (err: unknown) {
    console.error('Error en /api/whatsapp/notificar:', err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Error interno' },
      { status: 500 }
    );
  }
}
