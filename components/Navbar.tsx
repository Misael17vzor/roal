'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { inventarioService } from '../services/stockService';
import { Perfil } from '../types/stock';

export default function NavbarROAL() {
  const pathname = usePathname();
  const router = useRouter();
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [alertasStock, setAlertasStock] = useState(0);

  useEffect(() => {
    if (pathname === '/login') return;

    inventarioService.obtenerSesionYPerfil().then(async ({ user, perfil }) => {
      if (!user) {
        router.push('/login');
        return;
      }
      setPerfil(perfil);
      const prods = await inventarioService.listarProductos();
      setAlertasStock(prods.filter((p) => Number(p.stock_actual) <= Number(p.stock_minimo)).length);
    });
  }, [pathname, router]);

  if (pathname === '/login') return null;

  const esAdmin = perfil?.rol === 'admin';

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.push('/login');
  };

  const navItem = (href: string, label: string) => {
    const activo = href === '/' ? pathname === '/' : pathname.startsWith(href);
    return (
      <Link
        href={href}
        className={`px-2.5 py-1 rounded transition ${
          activo ? 'bg-slate-100 font-semibold text-slate-900' : 'hover:bg-slate-50 text-slate-700'
        }`}
      >
        {label}
      </Link>
    );
  };

  return (
    <header className="bg-white border-b border-slate-200 px-4 h-11 flex items-center justify-between text-xs sticky top-0 z-20">
      <div className="flex items-center gap-5">
        <Link href="/" className="flex items-center gap-2 font-semibold text-slate-800">
          <span className="w-6 h-6 rounded bg-gradient-to-br from-amber-500 via-[#714B67] to-purple-800 flex items-center justify-center text-white text-xs font-bold">
            ⬡
          </span>
          <span className="text-[15px]">Inventario</span>
        </Link>

        <nav className="hidden md:flex items-center gap-1 text-[13px]">
          {navItem('/', 'Información general')}
          {navItem('/operaciones', 'Operaciones')}
          {navItem('/productos', 'Productos')}
          {navItem('/reportes', 'Reportes')}
          {esAdmin && navItem('/configuracion', 'Configuración')}
        </nav>
      </div>

      <div className="flex items-center gap-3">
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