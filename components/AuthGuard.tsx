'use client';

import { ReactNode, Suspense, useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { invalidarCache, guardarCache } from '@/lib/cache';
import { supabase } from '@/lib/supabase';
import { Perfil, RolUsuario } from '@/types/stock';

type EstadoAuth = 'verificando' | 'autenticado' | 'no_autenticado';

const RUTAS_PUBLICAS = ['/login'];

const RUTAS_SOLO_ADMIN = [
  '/configuracion',
  '/operaciones/ajustes',
  '/reportes/precios',
];

const RUTAS_SOLO_STAFF = ['/productos', '/operaciones', '/reportes'];

const CLAVES_CACHE_SESION = [
  'perfil_actual',
  'pedidos_recientes*',
  'operaciones*',
  'operacion_*',
  'perfiles',
  'movimientos_reporte',
  'historial_precios',
  'productos',
  'ajustes',
  'whatsapp_estado',
];

function coincideRuta(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

export function esRutaPublica(pathname: string): boolean {
  return RUTAS_PUBLICAS.some((ruta) => coincideRuta(pathname, ruta));
}

export function obtenerRutaInicioPorRol(rol?: RolUsuario | null): string {
  if (rol === 'estacion33' || rol === 'comprador') {
    return '/pedidos';
  }
  return '/';
}

export function puedeAccederRuta(pathname: string, rol: RolUsuario): boolean {
  if (pathname === '/') {
    return rol === 'admin' || rol === 'almacenista';
  }

  if (RUTAS_SOLO_ADMIN.some((ruta) => coincideRuta(pathname, ruta))) {
    return rol === 'admin';
  }

  if (RUTAS_SOLO_STAFF.some((ruta) => coincideRuta(pathname, ruta))) {
    return rol === 'admin' || rol === 'almacenista';
  }

  return true;
}

export function esRutaRedireccionSegura(destino: string | null): destino is string {
  if (!destino) return false;
  return destino.startsWith('/') && !destino.startsWith('//') && !esRutaPublica(destino);
}

function PantallaEstadoAuth({ texto }: { texto: string }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F2F2F2] p-4">
      <div className="roal-card px-6 py-5 flex items-center gap-3 text-xs font-medium text-neutral-600">
        <span className="w-4 h-4 rounded-full border-2 border-[#BF8B2A] border-t-transparent animate-spin" />
        <span>{texto}</span>
      </div>
    </div>
  );
}

function AuthGuardContenido({ children }: { children: ReactNode }) {
  const pathname = usePathname() || '/';
  const router = useRouter();

  const [estado, setEstado] = useState<EstadoAuth>('verificando');
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [sinPerfil, setSinPerfil] = useState(false);

  const rutaEsPublica = esRutaPublica(pathname);

  const limpiarSesionLocal = useCallback(() => {
    invalidarCache(...CLAVES_CACHE_SESION);
    setPerfil(null);
    setSinPerfil(false);
    setEstado('no_autenticado');
  }, []);

  const verificarSesion = useCallback(
    async (estaActivo: () => boolean = () => true) => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!estaActivo()) return;

        if (!session?.user) {
          limpiarSesionLocal();
          return;
        }

        const [
          {
            data: { user },
            error: userError,
          },
          { data: perfilData, error: perfilError },
        ] = await Promise.all([
          supabase.auth.getUser(),
          supabase.from('perfiles').select('*').eq('id', session.user.id).single(),
        ]);

        if (!estaActivo()) return;

        const esErrorAuthExplicito =
          userError?.status === 401 ||
          userError?.status === 403 ||
          userError?.name === 'AuthSessionMissingError' ||
          (!userError && !user);

        if (esErrorAuthExplicito) {
          await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
          if (!estaActivo()) return;
          limpiarSesionLocal();
          return;
        }

        if (perfilError || !perfilData) {
          if (perfilError?.message?.toLowerCase().includes('fetch')) {
            return;
          }
          invalidarCache(...CLAVES_CACHE_SESION);
          setPerfil(null);
          setSinPerfil(true);
          setEstado('autenticado');
          return;
        }

        const perfilTipado = perfilData as Perfil;
        guardarCache('perfil_actual', perfilTipado);
        setPerfil(perfilTipado);
        setSinPerfil(false);
        setEstado('autenticado');
      } catch {
        // Ignorar errores transitorios si el componente se desmontó
      }
    },
    [limpiarSesionLocal]
  );

  useEffect(() => {
    let activo = true;
    const estaActivo = () => activo;

    const iniciar = async () => {
      await Promise.resolve();
      if (!activo) return;
      await verificarSesion(estaActivo);
    };

    void iniciar();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!activo) return;

      if (event === 'SIGNED_OUT') {
        limpiarSesionLocal();
        return;
      }

      if (!session?.user && event !== 'INITIAL_SESSION') {
        limpiarSesionLocal();
        return;
      }

      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        void verificarSesion(estaActivo);
      }
    });

    return () => {
      activo = false;
      subscription.unsubscribe();
    };
  }, [verificarSesion, limpiarSesionLocal]);

  useEffect(() => {
    if (estado === 'no_autenticado' && !rutaEsPublica) {
      const search = typeof window !== 'undefined' ? window.location.search : '';
      const rutaActual = `${pathname}${search}`;
      const destinoLogin =
        rutaActual && rutaActual !== '/'
          ? `/login?redirect=${encodeURIComponent(rutaActual)}`
          : '/login';
      router.replace(destinoLogin);
      return;
    }

    if (estado === 'autenticado' && perfil && rutaEsPublica) {
      const params =
        typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      const redirectParam = params?.get('redirect') ?? null;
      const rutaSoloPath = redirectParam ? redirectParam.split('?')[0] : '';

      const destino =
        esRutaRedireccionSegura(redirectParam) && puedeAccederRuta(rutaSoloPath, perfil.rol)
          ? redirectParam
          : obtenerRutaInicioPorRol(perfil.rol);

      router.replace(destino);
      return;
    }

    if (
      estado === 'autenticado' &&
      perfil &&
      !rutaEsPublica &&
      !puedeAccederRuta(pathname, perfil.rol)
    ) {
      router.replace(obtenerRutaInicioPorRol(perfil.rol));
    }
  }, [estado, perfil, pathname, rutaEsPublica, router]);

  const handleCerrarSesion = async () => {
    invalidarCache(...CLAVES_CACHE_SESION);
    await supabase.auth.signOut().catch(() => undefined);
    setPerfil(null);
    setSinPerfil(false);
    setEstado('no_autenticado');
    router.replace('/login');
  };

  if (rutaEsPublica) {
    if (estado === 'autenticado' && perfil) {
      return <PantallaEstadoAuth texto="Redirigiendo…" />;
    }
    return <>{children}</>;
  }

  if (estado === 'verificando' || estado === 'no_autenticado') {
    return (
      <PantallaEstadoAuth
        texto={
          estado === 'no_autenticado'
            ? 'Redirigiendo al inicio de sesión…'
            : 'Verificando sesión…'
        }
      />
    );
  }

  if (sinPerfil || !perfil) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F2F2F2] p-4">
        <div className="roal-card max-w-md w-full p-6 space-y-3 text-xs">
          <div className="font-bold text-rose-600 text-sm">Perfil no configurado</div>
          <p className="text-neutral-600">
            Tu cuenta autenticada no tiene un perfil asignado en el sistema ROAL. Contacta al
            administrador o vuelve a iniciar sesión.
          </p>
          <button
            type="button"
            onClick={handleCerrarSesion}
            className="roal-btn-primary px-4 py-2 cursor-pointer"
          >
            Volver al inicio de sesión
          </button>
        </div>
      </div>
    );
  }

  if (!puedeAccederRuta(pathname, perfil.rol)) {
    return <PantallaEstadoAuth texto="Redirigiendo…" />;
  }

  return <>{children}</>;
}

export default function AuthGuard({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<PantallaEstadoAuth texto="Verificando sesión…" />}>
      <AuthGuardContenido>{children}</AuthGuardContenido>
    </Suspense>
  );
}
