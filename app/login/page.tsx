'use client';

import { useState } from 'react';
import { supabase } from '@/lib/supabase';

export default function LoginPage() {
  const [modoRegistro, setModoRegistro] = useState(false);
  const [form, setForm] = useState({ email: '', password: '', nombre: '' });
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);

  const ejecutarLogin = async () => {
    if (cargando) return;
    if (!form.email.trim() || !form.password) {
      setError('Ingresa tu correo y contraseña.');
      return;
    }

    setError('');
    setCargando(true);

    try {
      if (modoRegistro) {
        const { error: errReg } = await supabase.auth.signUp({
          email: form.email.trim(),
          password: form.password,
          options: { data: { nombre: form.nombre.trim() } },
        });
        if (errReg) {
          setError(errReg.message);
          return;
        }
      } else {
        const { data, error: errLogin } = await supabase.auth.signInWithPassword({
          email: form.email.trim(),
          password: form.password,
        });
        if (errLogin) {
          setError(`Error: ${errLogin.message}`);
          return;
        }
        if (!data.session) {
          setError('No se pudo crear la sesión en este navegador.');
          return;
        }
      }

      // Esperar 150ms a que localStorage guarde el token antes de entrar
      setTimeout(() => {
        window.location.href = '/';
      }, 150);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error de conexión con Supabase.');
    } finally {
      setCargando(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f0f2f5] p-4">
      <div className="bg-white w-full max-w-sm rounded-lg shadow-md border border-slate-200 p-8 space-y-5">
        <div className="flex flex-col items-center">
          <div className="w-11 h-11 rounded-lg bg-[#714B67] flex items-center justify-center text-white font-bold text-xl mb-3">
            GR
          </div>
          <h1 className="text-xl font-bold text-slate-800">ROAL</h1>
          <p className="text-xs text-slate-500 mt-1">
            {modoRegistro ? 'Crear cuenta de usuario' : 'Inicia sesión para continuar'}
          </p>
        </div>

        <div
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              ejecutarLogin();
            }
          }}
          className="space-y-4"
        >
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-xs p-2.5 rounded">
              {error}
            </div>
          )}

          {modoRegistro && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nombre</label>
              <input
                type="text"
                value={form.nombre}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                className="w-full border border-slate-300 rounded px-3 py-2 text-sm"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Correo</label>
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full border border-slate-300 rounded px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Contraseña</label>
            <input
              type="password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className="w-full border border-slate-300 rounded px-3 py-2 text-sm"
            />
          </div>

          <button
            type="button"
            onClick={ejecutarLogin}
            disabled={cargando}
            className="w-full bg-[#714B67] hover:bg-[#5d3d54] text-white font-semibold py-2 rounded text-sm disabled:opacity-60"
          >
            {cargando ? 'Conectando...' : modoRegistro ? 'Registrarme' : 'Iniciar sesión'}
          </button>

          <div className="text-center">
            <button
              type="button"
              onClick={() => {
                setModoRegistro(!modoRegistro);
                setError('');
              }}
              className="text-xs text-[#017E84] hover:underline font-medium"
            >
              {modoRegistro ? 'Ya tengo cuenta' : 'Registrar nuevo usuario'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}