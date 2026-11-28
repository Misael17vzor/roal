'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { inventarioService } from '../services/stockService';
import { Perfil, Transferencia } from '../types/stock';

export default function ResumenInventarioPage() {
  const router = useRouter();
  const [transferencias, setTransferencias] = useState<Transferencia[]>([]);
  const [perfil, setPerfil] = useState<Perfil | null>(null);

  useEffect(() => {
    inventarioService.obtenerSesionYPerfil().then(({ perfil }) => setPerfil(perfil));
    inventarioService.listarTransferencias().then(setTransferencias);
  }, []);

  const recepciones = transferencias.filter((t) => t.tipo === 'ENTRADA');
  const entregas = transferencias.filter((t) => t.tipo === 'SALIDA');

  const handleNueva = async (tipo: 'ENTRADA' | 'SALIDA') => {
    if (!perfil) return;
    const { data } = await inventarioService.crearTransferencia(tipo, perfil.email, perfil.nombre || perfil.email);
    if (data) router.push(`/operaciones/${data.id}`);
  };

  return (
    <div className="min-h-screen bg-[#f9fafb]">
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex items-center justify-between">
        <h2 className="text-base font-medium text-slate-800">Resumen de inventario ⚙</h2>
        <span className="text-xs text-slate-500">1-2 / 2</span>
      </div>

      <main className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* Tarjeta Recepciones */}
        <div className="bg-white border border-slate-200 rounded-xs p-4 flex flex-col justify-between min-h-[220px]">
          <div>
            <div className="flex justify-between">
              <button onClick={() => router.push('/operaciones?tipo=ENTRADA')} className="text-[#017E84] font-semibold text-base hover:underline">
                Recepciones
              </button>
              <span className="text-xs text-slate-400">{recepciones.length} órdenes</span>
            </div>
            <div className="mt-3 flex gap-2">
              <button onClick={() => router.push('/operaciones?tipo=ENTRADA')} className="bg-[#714B67] text-white text-xs font-medium px-3.5 py-1.5 rounded-xs">
                Abrir
              </button>
              <button onClick={() => handleNueva('ENTRADA')} className="border border-slate-300 text-xs font-medium px-3 py-1.5 rounded-xs hover:bg-slate-50">
                + Nueva
              </button>
            </div>
          </div>
          <div className="mt-6 flex items-end justify-between gap-3 h-24 px-2">
            {[22, 65, 42, 58, 58, 16].map((h, i) => (
              <div key={i} style={{ height: `${h}%` }} className="flex-1 bg-[#e5e7eb] rounded-t-[1px]" />
            ))}
          </div>
        </div>

        {/* Tarjeta Órdenes de entrega */}
        <div className="bg-white border border-slate-200 rounded-xs p-4 flex flex-col justify-between min-h-[220px]">
          <div>
            <div className="flex justify-between">
              <button onClick={() => router.push('/operaciones?tipo=SALIDA')} className="text-[#017E84] font-semibold text-base hover:underline">
                Órdenes de entrega
              </button>
              <span className="text-xs text-slate-400">{entregas.length} órdenes</span>
            </div>
            <div className="mt-3 flex gap-2">
              <button onClick={() => router.push('/operaciones?tipo=SALIDA')} className="bg-[#714B67] text-white text-xs font-medium px-3.5 py-1.5 rounded-xs">
                Abrir
              </button>
              <button onClick={() => handleNueva('SALIDA')} className="border border-slate-300 text-xs font-medium px-3 py-1.5 rounded-xs hover:bg-slate-50">
                + Nueva
              </button>
            </div>
          </div>
          <div className="mt-6 flex items-end justify-between gap-3 h-24 px-2">
            {[42, 65, 16, 28, 10, 42].map((h, i) => (
              <div key={i} style={{ height: `${h}%` }} className="flex-1 bg-[#e5e7eb] rounded-t-[1px]" />
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}