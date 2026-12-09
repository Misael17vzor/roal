'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  guardarCache,
  invalidarCache,
  obtenerCache,
  suscribirCargaGlobal,
} from '../lib/cache';
import { inventarioService } from '../services/stockService';
import { Perfil } from '../types/stock';

const ETIQUETAS_ROL_NAV: Record<string, string> = {
  admin: 'Administrador',
  almacenista: 'Almacenista',
  estacion33: 'Sucursal Est. 33',
  comprador: 'Cliente',
};

function NavbarContenido() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();

  const [perfil, setPerfil] = useState<Perfil | null>(() => obtenerCache<Perfil>('perfil_actual'));
  const [cargandoGlobal, setCargandoGlobal] = useState(false);
  const [menuAbierto, setMenuAbierto] = useState<'ninguno' | 'operaciones' | 'reportes'>('ninguno');

  const navMenusRef = useRef<HTMLDivElement | null>(null);

  const enLogin = pathname === '/login' || pathname.startsWith('/login/');

  useEffect(() => {
    return suscribirCargaGlobal(setCargandoGlobal);
  }, []);

  useEffect(() => {
    if (enLogin) return;
    inventarioService.obtenerSesionYPerfil().then(({ perfil: p }) => {
      setPerfil(p);
      if (p) guardarCache('perfil_actual', p);
    });
  }, [enLogin, pathname]);

  useEffect(() => {
    const manejarClickFuera = (e: MouseEvent) => {
      if (navMenusRef.current && !navMenusRef.current.contains(e.target as Node)) {
        setMenuAbierto('ninguno');
      }
    };
    const manejarTecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuAbierto('ninguno');
      }
    };
    document.addEventListener('mousedown', manejarClickFuera);
    document.addEventListener('keydown', manejarTecla);
    return () => {
      document.removeEventListener('mousedown', manejarClickFuera);
      document.removeEventListener('keydown', manejarTecla);
    };
  }, []);

  const tipoQuery = searchParams.get('tipo');
  useEffect(() => {
    const t = setTimeout(() => setMenuAbierto('ninguno'), 0);
    return () => clearTimeout(t);
  }, [pathname, tipoQuery]);

  if (enLogin) return null;

  const handleSalir = async () => {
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
    await inventarioService.cerrarSesion();
    router.push('/login');
  };

  const rol = perfil?.rol;
  const esAdmin = rol === 'admin';
  const esStaff = rol === 'admin' || rol === 'almacenista';

  const enSeccionOperaciones = pathname.startsWith('/operaciones');
  const enSeccionReportes = pathname.startsWith('/reportes');

  const claseLink = (activo: boolean) =>
    `px-3 py-1.5 rounded-xl text-xs transition-colors ${
      activo
        ? 'bg-[#0D0D0D] text-[#F2CA50] font-semibold shadow-xs'
        : 'text-neutral-600 hover:text-[#0D0D0D] hover:bg-[#F2F2F2] font-medium'
    }`;

  return (
    <header className="bg-[#FEFEFE]/95 backdrop-blur-xs border-b border-neutral-200/80 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-40 print:hidden">
      {cargandoGlobal && (
        <div
          aria-label="Cargando datos"
          className="fixed top-0 left-0 right-0 h-[3px] z-50 overflow-hidden bg-[#F2CA50]/25 pointer-events-none"
        >
          <div className="h-full w-full bg-gradient-to-r from-[#F2CA50] via-[#BF8B2A] to-[#0D0D0D] animate-pulse" />
        </div>
      )}

      {/* Izquierda: Logo + Enlaces */}
      <div ref={navMenusRef} className="flex flex-wrap items-center gap-1.5">
        <Link
          href={esStaff ? '/' : '/pedidos'}
          className="flex items-center gap-2.5 mr-3 text-[#0D0D0D] font-bold text-sm tracking-tight"
        >
          <span className="w-8 h-8 rounded-xl bg-[#0D0D0D] text-[#F2CA50] text-xs font-extrabold flex items-center justify-center shadow-xs">
            GR
          </span>
          <div className="leading-tight">
            <span className="block font-bold text-[#0D0D0D]">ROAL</span>
            <span className="block text-[10px] font-medium text-[#BF8B2A]">Inventario</span>
          </div>
        </Link>

        {esStaff && (
          <Link href="/" className={claseLink(pathname === '/')}>
            Inicio
          </Link>
        )}

        <Link href="/pedidos" className={claseLink(pathname.startsWith('/pedidos'))}>
          Levantar Pedido
        </Link>

        {esStaff && (
          <>
            {/* MENÚ DESPLEGABLE DE OPERACIONES */}
            <div className="relative">
              <button
                type="button"
                aria-expanded={menuAbierto === 'operaciones'}
                aria-haspopup="menu"
                onClick={() =>
                  setMenuAbierto((prev) => (prev === 'operaciones' ? 'ninguno' : 'operaciones'))
                }
                className={`${claseLink(enSeccionOperaciones)} inline-flex items-center gap-1.5`}
              >
                <span>Operaciones</span>
                <span aria-hidden="true" className="text-[9px] opacity-70">
                  {menuAbierto === 'operaciones' ? '▲' : '▼'}
                </span>
              </button>

              {menuAbierto === 'operaciones' && (
                <div
                  role="menu"
                  className="absolute left-0 top-full mt-2 w-60 bg-[#FEFEFE] border border-neutral-200/90 rounded-2xl shadow-xl py-1.5 z-50 text-xs overflow-hidden"
                >
                  <Link
                    href="/operaciones?tipo=ENTRADA"
                    className={`block px-4 py-2.5 transition-colors ${
                      enSeccionOperaciones && tipoQuery === 'ENTRADA'
                        ? 'bg-[#F2CA50]/20 text-[#0D0D0D] font-semibold'
                        : 'text-neutral-700 hover:bg-[#F2F2F2]'
                    }`}
                  >
                    <div>Recepciones</div>
                    <div className="text-[10px] text-neutral-500 font-normal">
                      Entradas de mercancía y compras
                    </div>
                  </Link>

                  <Link
                    href="/operaciones?tipo=SALIDA"
                    className={`block px-4 py-2.5 border-t border-neutral-100 transition-colors ${
                      enSeccionOperaciones && tipoQuery === 'SALIDA'
                        ? 'bg-[#F2CA50]/20 text-[#0D0D0D] font-semibold'
                        : 'text-neutral-700 hover:bg-[#F2F2F2]'
                    }`}
                  >
                    <div>Órdenes de entrega</div>
                    <div className="text-[10px] text-neutral-500 font-normal">
                      Salidas, pedidos y despachos
                    </div>
                  </Link>

                  {esAdmin && (
                    <Link
                      href="/operaciones/ajustes"
                      className={`block px-4 py-2.5 border-t border-neutral-100 transition-colors ${
                        pathname.startsWith('/operaciones/ajustes')
                          ? 'bg-[#F2CA50]/20 text-[#0D0D0D] font-semibold'
                          : 'text-neutral-700 hover:bg-[#F2F2F2]'
                      }`}
                    >
                      <div>Ajuste de inventario</div>
                      <div className="text-[10px] text-neutral-500 font-normal">
                        Conteos físicos, mermas y correcciones
                      </div>
                    </Link>
                  )}
                </div>
              )}
            </div>

            <Link href="/productos" className={claseLink(pathname.startsWith('/productos'))}>
              Productos
            </Link>

            {/* MENÚ DESPLEGABLE DE REPORTES */}
            <div className="relative">
              <button
                type="button"
                aria-expanded={menuAbierto === 'reportes'}
                aria-haspopup="menu"
                onClick={() =>
                  setMenuAbierto((prev) => (prev === 'reportes' ? 'ninguno' : 'reportes'))
                }
                className={`${claseLink(enSeccionReportes)} inline-flex items-center gap-1.5`}
              >
                <span>Reportes</span>
                <span aria-hidden="true" className="text-[9px] opacity-70">
                  {menuAbierto === 'reportes' ? '▲' : '▼'}
                </span>
              </button>

              {menuAbierto === 'reportes' && (
                <div
                  role="menu"
                  className="absolute left-0 top-full mt-2 w-60 bg-[#FEFEFE] border border-neutral-200/90 rounded-2xl shadow-xl py-1.5 z-50 text-xs overflow-hidden"
                >
                  <Link
                    href="/reportes"
                    className={`block px-4 py-2.5 transition-colors ${
                      pathname === '/reportes' || pathname === '/reportes/'
                        ? 'bg-[#F2CA50]/20 text-[#0D0D0D] font-semibold'
                        : 'text-neutral-700 hover:bg-[#F2F2F2]'
                    }`}
                  >
                    <div>Análisis de movimientos</div>
                    <div className="text-[10px] text-neutral-500 font-normal">
                      Tabla dinámica y gráficas de stock
                    </div>
                  </Link>

                  {esAdmin && (
                    <Link
                      href="/reportes/precios"
                      className={`block px-4 py-2.5 border-t border-neutral-100 transition-colors ${
                        pathname === '/reportes/precios' || pathname === '/reportes/precios/'
                          ? 'bg-[#F2CA50]/20 text-[#0D0D0D] font-semibold'
                          : 'text-neutral-700 hover:bg-[#F2F2F2]'
                      }`}
                    >
                      <div>Histórico de precios</div>
                      <div className="text-[10px] text-neutral-500 font-normal">
                        Compra, Venta Normal y Estación 33
                      </div>
                    </Link>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {esAdmin && (
          <Link href="/configuracion" className={claseLink(pathname.startsWith('/configuracion'))}>
            Configuración
          </Link>
        )}
      </div>

      {/* Derecha: Perfil estilo SaaS + Salir */}
      <div className="flex items-center gap-3 text-xs">
        {perfil && (
          <div className="flex items-center gap-2.5 pr-1">
            <span className="w-8 h-8 rounded-full bg-gradient-to-br from-[#F2CA50] to-[#BF8B2A] text-[#0D0D0D] font-bold flex items-center justify-center uppercase text-xs shadow-xs">
              {(perfil.nombre || perfil.email || 'U')[0]}
            </span>
            <div className="hidden sm:block leading-tight">
              <div className="font-semibold text-[#0D0D0D]">{perfil.nombre}</div>
              <div className="text-[10px] text-neutral-500">
                {ETIQUETAS_ROL_NAV[perfil.rol] || perfil.rol}
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={handleSalir}
          className="border border-neutral-200 bg-[#FEFEFE] hover:bg-[#F2F2F2] text-[#0D0D0D] font-medium px-3 py-1.5 rounded-xl transition-colors"
        >
          Salir
        </button>
      </div>
    </header>
  );
}

export default function Navbar() {
  return (
    <Suspense
      fallback={<header className="h-14 bg-[#FEFEFE] border-b border-neutral-200/80 print:hidden" />}
    >
      <NavbarContenido />
    </Suspense>
  );
}
