'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { inventarioService } from '../services/stockService';
import { Perfil } from '../types/stock';

function NavbarContenido() {
  const pathname = usePathname();
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [alertasStock, setAlertasStock] = useState(0);
  const [verificando, setVerificando] = useState(true);

  useEffect(() => {
    if (pathname === '/login') {
      setVerificando(false);
      return;
    }

    let activo = true;

    const timeoutId = setTimeout(() => {
      if (activo) {
        window.location.replace('/login');
      }
    }, 3000);

    const validarAcceso = async () => {
      try {
        const { data: { session }, error } = await supabase.auth.getSession();

        if (!activo) return;
        clearTimeout(timeoutId);

        if (error || !session?.user) {
          window.location.replace('/login');
          return;
        }

        setVerificando(false);

        const { perfil: perfilData } = await inventarioService.obtenerSesionYPerfil();
        if (activo && perfilData) setPerfil(perfilData);

        const prods = await inventarioService.listarProductos();
        if (activo) {
          setAlertasStock(
            prods.filter((p) => Number(p.stock_actual) <= Number(p.stock_minimo)).length
          );
        }
      } catch {
        if (activo) {
          clearTimeout(timeoutId);
          window.location.replace('/login');
        }
      }
    };

    validarAcceso();

    return () => {
      activo = false;
      clearTimeout(timeoutId);
    };
  }, [pathname]);

  if (pathname === '/login') return null;

  if (verificando) {
    return (
      <div className="fixed inset-0 bg-[#f9fafb] z-50 flex flex-col items-center justify-center gap-3 text-xs text-slate-500">
        <span>Verificando sesión...</span>
        <a
          href="/login"
          className="text-[#017E84] underline font-semibold px-3 py-1.5 border border-slate-200 rounded bg-white"
        >
          Ir al inicio de sesión
        </a>
      </div>
    );
  }

  const esAdmin = perfil?.rol === 'admin';

  const handleLogout = async () => {
    await supabase.auth.signOut();
    window.location.replace('/login');
  };

  const navItem = (href: string, label: string) => {
    const activo = href === '/' ? pathname === '/' : pathname.startsWith(href);
    return (
      <Link
        href={href}
        className={`px-2.5 py-1 rounded transition whitespace-nowrap ${
          activo ? 'bg-slate-100 font-semibold text-slate-900' : 'hover:bg-slate-50 text-slate-700'
        }`}
      >
        {label}
      </Link>
    );
  };

  return (
    <header className="bg-white border-b border-slate-200 px-3 sm:px-4 min-h-11 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs sticky top-0 z-20">
      <div className="flex items-center gap-3 sm:gap-5 overflow-x-auto">
        <Link href="/" className="flex items-center gap-2 font-semibold text-slate-800 shrink-0">
          <span className="w-6 h-6 rounded bg-gradient-to-br from-amber-500 via-[#714B67] to-purple-800 flex items-center justify-center text-white text-xs font-bold">
            ⬡
          </span>
          <span className="text-[15px]">Inventario</span>
        </Link>

        <nav className="flex items-center gap-1 text-[12px] sm:text-[13px]">
          {navItem('/', 'Inicio')}
          {navItem('/operaciones', 'Operaciones')}
          {navItem('/productos', 'Productos')}
          {navItem('/reportes', 'Reportes')}
          {esAdmin && navItem('/configuracion', 'Configuración')}
        </nav>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <Link href="/productos" className="relative p-1 text-slate-600 hover:bg-slate-100 rounded" title="Stock bajo">
          <span>💬</span>
          <span className="absolute -top-1 -right-1 bg-[#017E84] text-white text-[10px] font-bold px-1 rounded-full">
            {alertasStock}
          </span>
        </Link>
        <span className="text-slate-600 font-medium hidden sm:inline">{perfil?.nombre || perfil?.email}</span>
        <span
          className={`w-6 h-6 rounded flex items-center justify-center font-bold text-white uppercase ${
            esAdmin ? 'bg-[#714B67]' : 'bg-[#017E84]'
          }`}
        >
          {(perfil?.nombre || perfil?.email || 'U')[0]}
        </span>
        <button
          onClick={handleLogout}
          className="text-slate-500 hover:text-red-600 border border-slate-200 px-2 py-0.5 rounded"
        >
          Salir
        </button>
      </div>
    </header>
  );
}

export default function NavbarROAL() {
  return (
    <Suspense fallback={<div className="h-11 bg-white border-b border-slate-200" />}>
      <NavbarContenido />
    </Suspense>
  );
}