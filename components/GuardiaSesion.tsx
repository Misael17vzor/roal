'use client';

import { Suspense, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { obtenerToken, limpiarToken } from '../lib/apiClient';
import { guardarCache, invalidarCache, obtenerCache } from '../lib/cache';
import { inventarioService } from '../services/stockService';
import { Perfil } from '../types/stock';

function limpiarSesionLocal() {
  limpiarToken();
  invalidarCache(
    'perfil_actual',
    'pedidos_recientes*',
    'operaciones*',
    'operacion_*',
    'perfiles',
    'movimientos_reporte',
    'historial_precios',
    'productos',
    'ajustes'
  );
}

function GuardiaSesionContenido({
  navbar,
  children,
}: {
  navbar: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const enLogin = pathname === '/login' || pathname.startsWith('/login/');

  const [autorizado, setAutorizado] = useState(false);

  useEffect(() => {
    if (enLogin) return;

    let cancelado = false;

    const verificar = async () => {
      const token = obtenerToken();
      if (!token) {
        limpiarSesionLocal();
        router.replace('/login');
        return;
      }

      const perfilEnCache = obtenerCache<Perfil>('perfil_actual');
      if (perfilEnCache) {
        setAutorizado(true);
      }

      const { perfil } = await inventarioService.obtenerSesionYPerfil();
      if (cancelado) return;

      if (!perfil) {
        setAutorizado(false);
        limpiarSesionLocal();
        router.replace('/login');
        return;
      }

      guardarCache('perfil_actual', perfil);
      setAutorizado(true);
    };

    void verificar();

    return () => {
      cancelado = true;
    };
  }, [enLogin, pathname, router]);

  if (enLogin) {
    return (
      <main id="contenido-principal" className="flex-1 flex flex-col">
        {children}
      </main>
    );
  }

  if (!autorizado || typeof window === 'undefined' || !obtenerToken()) {
    return (
      <main
        id="contenido-principal"
        className="flex-1 min-h-screen bg-[#F2F2F2] flex items-center justify-center p-6"
      >
        <div className="roal-card px-6 py-5 flex items-center gap-3 text-xs text-neutral-600">
          <span className="w-4 h-4 rounded-full border-2 border-[#BF8B2A] border-t-transparent animate-spin" />
          <span>Verificando sesión…</span>
        </div>
      </main>
    );
  }

  return (
    <>
      {navbar}
      <main id="contenido-principal" className="flex-1 flex flex-col">
        {children}
      </main>
    </>
  );
}

export default function GuardiaSesion({
  navbar,
  children,
}: {
  navbar: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <main
          id="contenido-principal"
          className="flex-1 min-h-screen bg-[#F2F2F2] flex items-center justify-center p-6"
        >
          <div className="roal-card px-6 py-5 flex items-center gap-3 text-xs text-neutral-600">
            <span className="w-4 h-4 rounded-full border-2 border-[#BF8B2A] border-t-transparent animate-spin" />
            <span>Cargando…</span>
          </div>
        </main>
      }
    >
      <GuardiaSesionContenido navbar={navbar}>{children}</GuardiaSesionContenido>
    </Suspense>
  );
}
