// app/productos/page.tsx
'use client';

import { useEffect, useState } from 'react';
import { inventarioService } from '../../services/stockService';
import { Producto } from '../../types/stock';

export default function ProductosPage() {
  const [productos, setProductos] = useState<Producto[]>([]);
  const [cargando, setCargando] = useState(true);
  const [mostrarForm, setMostrarForm] = useState(false);
  const [form, setForm] = useState({
    codigo_barras: '',
    nombre: '',
    unidad_medida: 'Unidades',
    costo: '0',
    precio_venta: '0',
    stock_actual: '0',
    stock_minimo: '0',
  });

  const cargar = async () => {
    try {
      setCargando(true);
      const data = await inventarioService.listarProductos();
      setProductos(data);
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    cargar();
  }, []);

  const handleGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error } = await inventarioService.guardarProducto({
      codigo_barras: form.codigo_barras,
      nombre: form.nombre,
      unidad_medida: form.unidad_medida,
      costo: Number(form.costo),
      precio_venta: Number(form.precio_venta),
      stock_actual: Number(form.stock_actual),
      stock_minimo: Number(form.stock_minimo),
    });
    if (error) {
      alert('Error al guardar producto: ' + error.message);
      return;
    }
    setMostrarForm(false);
    setForm({
      codigo_barras: '',
      nombre: '',
      unidad_medida: 'Unidades',
      costo: '0',
      precio_venta: '0',
      stock_actual: '0',
      stock_minimo: '0',
    });
    cargar();
  };

  return (
    <div className="min-h-screen bg-[#f9fafb] text-[#374151]">
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setMostrarForm(!mostrarForm)}
            className="bg-[#714B67] hover:bg-[#5d3d54] text-white text-xs font-semibold px-3 py-1.5 rounded-xs"
          >
            {mostrarForm ? 'Cancelar' : 'Nuevo'}
          </button>
          <h1 className="text-sm font-semibold text-slate-800">Productos</h1>
        </div>
        <span className="text-xs text-slate-500">{productos.length} productos</span>
      </div>

      <div className="p-4 space-y-4">
        {mostrarForm && (
          <form
            onSubmit={handleGuardar}
            className="bg-white border border-slate-200 rounded-xs p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs"
          >
            <input
              required
              placeholder="Código / SKU"
              value={form.codigo_barras}
              onChange={(e) => setForm({ ...form, codigo_barras: e.target.value })}
              className="border border-slate-300 rounded-xs px-2.5 py-1.5"
            />
            <input
              required
              placeholder="Nombre del producto"
              value={form.nombre}
              onChange={(e) => setForm({ ...form, nombre: e.target.value })}
              className="border border-slate-300 rounded-xs px-2.5 py-1.5"
            />
            <input
              placeholder="Unidad (ej. Pza, Kg)"
              value={form.unidad_medida}
              onChange={(e) => setForm({ ...form, unidad_medida: e.target.value })}
              className="border border-slate-300 rounded-xs px-2.5 py-1.5"
            />
            <input
              type="number"
              placeholder="Stock inicial"
              value={form.stock_actual}
              onChange={(e) => setForm({ ...form, stock_actual: e.target.value })}
              className="border border-slate-300 rounded-xs px-2.5 py-1.5"
            />
            <button
              type="submit"
              className="bg-[#017E84] text-white font-semibold py-1.5 px-3 rounded-xs md:col-span-4 w-fit"
            >
              Guardar producto
            </button>
          </form>
        )}

        <div className="bg-white border border-slate-200 rounded-xs overflow-x-auto">
          {cargando ? (
            <div className="p-6 text-xs text-slate-500">Cargando productos...</div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-700">
                  <th className="py-2.5 px-3">Código</th>
                  <th className="py-2.5 px-3">Nombre</th>
                  <th className="py-2.5 px-3 text-right">Stock actual</th>
                  <th className="py-2.5 px-3 text-right">Stock mínimo</th>
                  <th className="py-2.5 px-3">Unidad</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {productos.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-mono">{p.codigo_barras}</td>
                    <td className="py-2.5 px-3 font-medium">{p.nombre}</td>
                    <td className="py-2.5 px-3 text-right font-semibold">{p.stock_actual}</td>
                    <td className="py-2.5 px-3 text-right text-slate-500">{p.stock_minimo}</td>
                    <td className="py-2.5 px-3 text-slate-500">{p.unidad_medida}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}