import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

function getSupabaseAdmin() {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) {
    throw new Error('Falta configurar SUPABASE_SERVICE_ROLE_KEY en .env.local');
  }
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

// ALTA DE USUARIO NUEVO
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

    const supabaseAdmin = getSupabaseAdmin();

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

// EDICIÓN DE USUARIO EXISTENTE
export async function PUT(request: Request) {
  try {
    const body = await request.json();
    const { id, email, password, nombre, usuario, telefono, rol } = body;

    if (!id || !email || !nombre || !rol) {
      return NextResponse.json(
        { error: 'ID, nombre, correo y rol son obligatorios.' },
        { status: 400 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();

    const authUpdatePayload: {
      email: string;
      email_confirm: boolean;
      password?: string;
      user_metadata: Record<string, string>;
    } = {
      email: email.trim(),
      email_confirm: true,
      user_metadata: {
        nombre: nombre.trim(),
        usuario: (usuario || '').trim(),
        telefono: (telefono || '').trim(),
        rol,
      },
    };

    if (password && password.trim().length >= 6) {
      authUpdatePayload.password = password.trim();
    }

    const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(
      id,
      authUpdatePayload
    );

    if (authError) {
      return NextResponse.json({ error: authError.message }, { status: 400 });
    }

    const { error: perfilError } = await supabaseAdmin
      .from('perfiles')
      .update({
        email: email.trim(),
        nombre: nombre.trim(),
        usuario: (usuario || '').trim(),
        telefono: (telefono || '').trim(),
        rol,
      })
      .eq('id', id);

    if (perfilError) {
      return NextResponse.json({ error: perfilError.message }, { status: 400 });
    }

    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error interno del servidor' },
      { status: 500 }
    );
  }
}

// ELIMINACIÓN DE USUARIO
export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: 'Falta el ID del usuario a eliminar.' }, { status: 400 });
    }

    const supabaseAdmin = getSupabaseAdmin();

    // 1. Eliminar de tabla perfiles
    const { error: perfilError } = await supabaseAdmin.from('perfiles').delete().eq('id', id);
    if (perfilError) {
      return NextResponse.json({ error: perfilError.message }, { status: 400 });
    }

    // 2. Eliminar de Supabase Auth
    const { error: authError } = await supabaseAdmin.auth.admin.deleteUser(id);
    if (authError) {
      return NextResponse.json({ error: authError.message }, { status: 400 });
    }

    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error interno del servidor' },
      { status: 500 }
    );
  }
}