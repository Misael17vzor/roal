'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '../lib/supabase';
import {
  guardarCache,
  invalidarCache,
  obtenerCache,
  suscribirCargaGlobal,
} from '../lib/cache';
import { inventarioService } from '../services/stockService';
import { Perfil } from '../types/stock';

function NavbarContenido() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();

  const [perfil, setPerfil] = useState<Perfil | null>(() => obtenerCache<Perfil>('perfil_actual'));
  const [cargandoGlobal, setCargandoGlobal] = useState(false);
  const [menuAbierto, setMenuAbierto] = useState<'ninguno' | 'operaciones' | 'reportes'>('ninguno');

  const navMenusRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return suscribirCargaGlobal(setCargandoGlobal);
  }, []);

  useEffect(() => {
    inventarioService.obtenerSesionYPerfil().then(({ perfil: p }) => {
      setPerfil(p);
      if (p) guardarCache('perfil_actual', p);
    });
  }, [pathname]);

  // Cerrar menús desplegables al hacer clic fuera
  useEffect(() => {
    const manejarClickFuera = (e: MouseEvent) => {
      if (navMenusRef.current && !navMenusRef.current.contains(e.target as Node)) {
        setMenuAbierto('ninguno');
      }
    };
    document.addEventListener('mousedown', manejarClickFuera);
    return () => document.removeEventListener('mousedown', manejarClickFuera);
  }, []);

  // Cerrar menús al cambiar de ruta o parámetro
  const tipoQuery = searchParams.get('tipo');
  useEffect(() => {
    setMenuAbierto('ninguno');
  }, [pathname, tipoQuery]);

  if (pathname === '/login') return null;

  const handleSalir = async () => {
    invalidarCache('perfil_actual', 'pedidos_recientes*', 'operaciones*', 'operacion_*', 'perfiles', 'movimientos_reporte', 'historial_precios', 'productos');
    await supabase.auth.signOut();
    router.push('/login');
  };

  const rol = perfil?.rol;
  const esAdmin = rol === 'admin';
  const esStaff = rol === 'admin' || rol === 'almacenista';

  const enSeccionOperaciones = pathname.startsWith('/operaciones');
  const enSeccionReportes = pathname.startsWith('/reportes');

  const claseLink = (activo: boolean) =>
    `px-2.5 py-1.5 rounded-xs text-xs transition ${
      activo
        ? 'bg-slate-100 font-semibold text-slate-900'
        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 font-medium'
    }`;

  return (
    <header className="bg-white border-b border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-40 print:hidden">
      {cargandoGlobal && (
        <div
          aria-label="Cargando datos"
          className="fixed top-0 left-0 right-0 h-[3px] z-50 overflow-hidden bg-teal-100/80 pointer-events-none"
        >
          <div className="h-full w-full bg-gradient-to-r from-[#017E84] via-[#714B67] to-[#017E84] animate-pulse" />
        </div>
      )}
      {/* Izquierda: Logo + Enlaces */}
      <div ref={navMenusRef} className="flex flex-wrap items-center gap-1 sm:gap-2">
        <Link
          href={esStaff ? '/' : '/pedidos'}
          className="flex items-center gap-2 mr-3 text-slate-800 font-bold text-sm"
        >
          <span className="w-6 h-6 rounded-xs bg-[#714B67] text-white text-xs font-bold flex items-center justify-center">
            GR
          </span>
          <span>Inventario</span>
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
                onClick={() =>
                  setMenuAbierto((prev) => (prev === 'operaciones' ? 'ninguno' : 'operaciones'))
                }
                className={`${claseLink(enSeccionOperaciones)} inline-flex items-center gap-1`}
              >
                <span>Operaciones</span>
                <span className="text-[10px] text-slate-400">
                  {menuAbierto === 'operaciones' ? '▲' : '▼'}
                </span>
              </button>

              {menuAbierto === 'operaciones' && (
                <div className="absolute left-0 top-full mt-1 w-56 bg-white border border-slate-200 rounded-xs shadow-lg py-1 z-50 text-xs">
                  <Link
                    href="/operaciones?tipo=ENTRADA"
                    className={`block px-3.5 py-2 transition ${
                      enSeccionOperaciones && tipoQuery === 'ENTRADA'
                        ? 'bg-teal-50 text-[#017E84] font-semibold'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div>Recepciones</div>
                    <div className="text-[10px] text-slate-400 font-normal">
                      Entradas de mercancía y compras
                    </div>
                  </Link>

                  <Link
                    href="/operaciones?tipo=SALIDA"
                    className={`block px-3.5 py-2 border-t border-slate-100 transition ${
                      enSeccionOperaciones && tipoQuery === 'SALIDA'
                        ? 'bg-teal-50 text-[#017E84] font-semibold'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div>Órdenes de entrega</div>
                    <div className="text-[10px] text-slate-400 font-normal">
                      Salidas, pedidos y despachos
                    </div>
                  </Link>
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
                onClick={() =>
                  setMenuAbierto((prev) => (prev === 'reportes' ? 'ninguno' : 'reportes'))
                }
                className={`${claseLink(enSeccionReportes)} inline-flex items-center gap-1`}
              >
                <span>Reportes</span>
                <span className="text-[10px] text-slate-400">
                  {menuAbierto === 'reportes' ? '▲' : '▼'}
                </span>
              </button>

              {menuAbierto === 'reportes' && (
                <div className="absolute left-0 top-full mt-1 w-56 bg-white border border-slate-200 rounded-xs shadow-lg py-1 z-50 text-xs">
                  <Link
                    href="/reportes"
                    className={`block px-3.5 py-2 transition ${
                      pathname === '/reportes'
                        ? 'bg-teal-50 text-[#017E84] font-semibold'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div>Análisis de movimientos</div>
                    <div className="text-[10px] text-slate-400 font-normal">
                      Tabla dinámica y gráficas de stock
                    </div>
                  </Link>

                  {esAdmin && (
                    <Link
                      href="/reportes/precios"
                      className={`block px-3.5 py-2 border-t border-slate-100 transition ${
                        pathname === '/reportes/precios'
                          ? 'bg-teal-50 text-[#017E84] font-semibold'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div>Histórico de precios</div>
                      <div className="text-[10px] text-slate-400 font-normal">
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

      {/* Derecha: Usuario activo + Salir */}
      <div className="flex items-center gap-2.5 text-xs">
        {perfil && (
          <div className="flex items-center gap-2">
            <span className="text-slate-600 font-medium hidden sm:inline">{perfil.nombre}</span>
            <span className="w-6 h-6 rounded-xs bg-[#714B67] text-white font-bold flex items-center justify-center uppercase text-[11px]">
              {(perfil.nombre || perfil.email || 'U')[0]}
            </span>
          </div>
        )}

        <button
          type="button"
          onClick={handleSalir}
          className="border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium px-2.5 py-1 rounded-xs"
        >
          Salir
        </button>
      </div>
    </header>
  );
}

export default function Navbar() {
  return (
    <Suspense fallback={<header className="h-11 bg-white border-b border-slate-200 print:hidden" />}>
      <NavbarContenido />
    </Suspense>
  );
}