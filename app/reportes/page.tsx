// app/reportes/page.tsx
'use client';

import { useEffect, useState } from 'react';
import { inventarioService } from '../../services/stockService';
import { Producto, Transferencia } from '../../types/stock';

export default function ReportesPage() {
  const [productos, setProductos] = useState<Producto[]>([]);
  const [transferencias, setTransferencias] = useState<Transferencia[]>([]);

  useEffect(() => {
    inventarioService.listarProductos().then(setProductos);
    inventarioService.listarTransferencias().then(setTransferencias);
  }, []);

  const valorTotal = productos.reduce(
    (acc, p) => acc + Number(p.stock_actual || 0) * Number(p.costo || 0),
    0
  );

  return (
    <div className="min-h-screen bg-[#f9fafb] text-[#374151]">
      <div className="bg-white border-b border-slate-200 px-4 py-2">
        <h1 className="text-sm font-semibold text-slate-800">Reportes de Inventario</h1>
      </div>

      <div className="p-4 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <div className="bg-white border border-slate-200 p-4 rounded-xs">
          <div className="text-slate-500">Productos activos</div>
          <div className="text-2xl font-bold text-slate-800 mt-1">{productos.length}</div>
        </div>
        <div className="bg-white border border-slate-200 p-4 rounded-xs">
          <div className="text-slate-500">Valoración de inventario</div>
          <div className="text-2xl font-bold text-[#017E84] mt-1">${valorTotal.toFixed(2)}</div>
        </div>
        <div className="bg-white border border-slate-200 p-4 rounded-xs">
          <div className="text-slate-500">Movimientos totales</div>
          <div className="text-2xl font-bold text-[#714B67] mt-1">{transferencias.length}</div>
        </div>
      </div>
    </div>
  );
}