import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { email, password, nombre, usuario, telefono, rol } = body;

    if (!email || !password || !nombre || !rol) {
      return NextResponse.json(
        { error: 'Nombre, correo, contraseña y rol son obligatorios.' },
        { status: 400 }
      );
    }

    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!serviceRoleKey) {
      return NextResponse.json(
        { error: 'Falta configurar SUPABASE_SERVICE_ROLE_KEY en .env.local' },
        { status: 500 }
      );
    }

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      serviceRoleKey,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    // 1. Crear usuario en Supabase Auth ya confirmado
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email: email.trim(),
      password,
      email_confirm: true,
      user_metadata: {
        nombre: nombre.trim(),
        usuario: (usuario || '').trim(),
        telefono: (telefono || '').trim(),
        rol,
      },
    });

    if (authError || !authData.user) {
      return NextResponse.json(
        { error: authError?.message || 'No se pudo crear el usuario.' },
        { status: 400 }
      );
    }

    // 2. Asegurar registro actualizado en tabla perfiles
    const { error: perfilError } = await supabaseAdmin.from('perfiles').upsert({
      id: authData.user.id,
      email: email.trim(),
      nombre: nombre.trim(),
      usuario: (usuario || '').trim(),
      telefono: (telefono || '').trim(),
      rol,
    });

    if (perfilError) {
      return NextResponse.json({ error: perfilError.message }, { status: 400 });
    }

    return NextResponse.json({ ok: true, userId: authData.user.id });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error interno del servidor' },
      { status: 500 }
    );
  }
}