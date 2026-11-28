'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import React from 'react';

export default function LoginPage() {
  const router = useRouter();
  const [modoRegistro, setModoRegistro] = useState(false);
  const [form, setForm] = useState({ email: '', password: '', nombre: '' });
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (modoRegistro) {
      const { error } = await supabase.auth.signUp({
        email: form.email.trim(),
        password: form.password,
        options: { data: { nombre: form.nombre.trim() } },
      });
      if (error) return setError(error.message);
    } else {
      const { error } = await supabase.auth.signInWithPassword({
        email: form.email.trim(),
        password: form.password,
      });
      if (error) return setError('Correo o contraseña incorrectos.');
    }
    router.push('/');
  };

  const h = React.createElement;

  return h('div', { className: 'min-h-screen flex items-center justify-center bg-[#f0f2f5] p-4' },
    h('div', { className: 'bg-white w-full max-w-sm rounded-lg shadow-md border border-slate-200 p-8 space-y-5' },
      h('div', { className: 'flex flex-col items-center' },
        h('div', { className: 'w-11 h-11 rounded-lg bg-[#714B67] flex items-center justify-center text-white font-bold text-xl mb-3' }, 'XD'),
        h('h1', { className: 'text-xl font-bold text-slate-800' }, 'Inventario'),
        h('p', { className: 'text-xs text-slate-500 mt-1' }, modoRegistro ? 'Crear cuenta de usuario' : 'Inicia sesión para continuar')
      ),
      h('form', { onSubmit: handleSubmit, className: 'space-y-4' },
        error && h('div', { className: 'bg-red-50 border border-red-200 text-red-700 text-xs p-2.5 rounded' }, error),
        modoRegistro && h('div', null,
          h('label', { className: 'block text-xs font-semibold text-slate-700 mb-1' }, 'Nombre'),
          h('input', {
            type: 'text', required: true, value: form.nombre,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, nombre: e.target.value }),
            className: 'w-full border border-slate-300 rounded px-3 py-2 text-sm',
          })
        ),
        h('div', null,
          h('label', { className: 'block text-xs font-semibold text-slate-700 mb-1' }, 'Correo'),
          h('input', {
            type: 'email', required: true, value: form.email,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, email: e.target.value }),
            className: 'w-full border border-slate-300 rounded px-3 py-2 text-sm',
          })
        ),
        h('div', null,
          h('label', { className: 'block text-xs font-semibold text-slate-700 mb-1' }, 'Contraseña'),
          h('input', {
            type: 'password', required: true, minLength: 6, value: form.password,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, password: e.target.value }),
            className: 'w-full border border-slate-300 rounded px-3 py-2 text-sm',
          })
        ),
        h('button', { type: 'submit', className: 'w-full bg-[#714B67] hover:bg-[#5d3d54] text-white font-semibold py-2 rounded text-sm' }, modoRegistro ? 'Registrarme' : 'Iniciar sesión'),
        h('div', { className: 'text-center' },
          h('button', {
            type: 'button',
            onClick: () => { setModoRegistro(!modoRegistro); setError(''); },
            className: 'text-xs text-[#017E84] hover:underline font-medium',
          }, modoRegistro ? 'Ya tengo cuenta' : 'Registrar nuevo usuario')
        )
      )
    )
  );
}