'use client';

import { useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';

export default function LoginPage() {
  const [modoRegistro, setModoRegistro] = useState(false);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);

  const nombreRef = useRef<HTMLInputElement | null>(null);
  const emailRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);

  const ejecutarLogin = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (cargando) return;

    const emailFinal = (emailRef.current?.value ?? '').trim();
    const passwordFinal = passwordRef.current?.value ?? '';
    const nombreFinal = (nombreRef.current?.value ?? '').trim();

    if (!emailFinal || !passwordFinal) {
      setError('Ingresa tu correo y contraseña.');
      return;
    }

    setError('');
    setCargando(true);

    try {
      if (modoRegistro) {
        const { data: regData, error: errReg } = await supabase.auth.signUp({
          email: emailFinal,
          password: passwordFinal,
          options: { data: { nombre: nombreFinal } },
        });
        if (errReg) {
          setError(errReg.message);
          return;
        }
        if (!regData.session) {
          setError('Cuenta creada. Revisa tu correo para confirmar e iniciar sesión.');
          return;
        }
      } else {
        const { data, error: errLogin } = await supabase.auth.signInWithPassword({
          email: emailFinal,
          password: passwordFinal,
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
      // AuthGuard escucha onAuthStateChange('SIGNED_IN') y realiza la redirección única según el rol.
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error de conexión con Supabase.');
    } finally {
      setCargando(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F2F2F2] p-4">
      <div className="roal-card w-full max-w-sm p-8 space-y-6">
        <div className="flex flex-col items-center text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#0D0D0D] text-[#F2CA50] flex items-center justify-center font-extrabold text-lg shadow-sm mb-3">
            GR
          </div>
          <h1 className="text-xl font-bold text-[#0D0D0D] tracking-tight text-balance">ROAL</h1>
          <p className="text-xs text-neutral-500 mt-1">
            {modoRegistro ? 'Crear cuenta de usuario' : 'Inicia sesión para continuar'}
          </p>
        </div>

        <form onSubmit={ejecutarLogin} className="space-y-4">
          {error && (
            <div
              role="alert"
              aria-live="polite"
              className="bg-rose-50 border border-rose-200 text-rose-700 text-xs p-3 rounded-xl"
            >
              {error}
            </div>
          )}

          {modoRegistro && (
            <div>
              <label
                htmlFor="login-nombre"
                className="block text-xs font-semibold text-[#0D0D0D] mb-1.5"
              >
                Nombre
              </label>
              <input
                ref={nombreRef}
                id="login-nombre"
                name="name"
                type="text"
                autoComplete="name"
                placeholder="Ej. Estación 33 Centro…"
                defaultValue=""
                className="w-full border border-neutral-200 bg-[#FEFEFE] rounded-xl px-3.5 py-2.5 text-sm text-[#0D0D0D] focus-visible:outline-none focus-visible:border-[#BF8B2A] focus-visible:ring-2 focus-visible:ring-[#F2CA50]/40"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="login-email"
              className="block text-xs font-semibold text-[#0D0D0D] mb-1.5"
            >
              Correo
            </label>
            <input
              ref={emailRef}
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              spellCheck={false}
              placeholder="usuario@roal.com…"
              defaultValue=""
              className="w-full border border-neutral-200 bg-[#FEFEFE] rounded-xl px-3.5 py-2.5 text-sm text-[#0D0D0D] focus-visible:outline-none focus-visible:border-[#BF8B2A] focus-visible:ring-2 focus-visible:ring-[#F2CA50]/40"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-xs font-semibold text-[#0D0D0D] mb-1.5"
            >
              Contraseña
            </label>
            <input
              ref={passwordRef}
              id="login-password"
              name="password"
              type="password"
              autoComplete={modoRegistro ? 'new-password' : 'current-password'}
              placeholder="••••••"
              defaultValue=""
              className="w-full border border-neutral-200 bg-[#FEFEFE] rounded-xl px-3.5 py-2.5 text-sm text-[#0D0D0D] focus-visible:outline-none focus-visible:border-[#BF8B2A] focus-visible:ring-2 focus-visible:ring-[#F2CA50]/40"
            />
          </div>

          <button
            type="submit"
            disabled={cargando}
            className="roal-btn-primary w-full py-2.5 text-sm cursor-pointer disabled:opacity-60"
          >
            {cargando ? 'Conectando…' : modoRegistro ? 'Registrarme' : 'Iniciar sesión'}
          </button>

          <div className="text-center pt-1">
            <button
              type="button"
              onClick={() => {
                setModoRegistro(!modoRegistro);
                setError('');
              }}
              className="text-xs text-[#BF8B2A] hover:text-[#0D0D0D] hover:underline font-semibold transition-colors"
            >
              {modoRegistro ? 'Ya tengo cuenta' : 'Registrar nuevo usuario'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
