'use client';

import { useEffect, useState } from 'react';
import { CATEGORIAS_ROBLES, inventarioService } from '../../services/stockService';
import { Producto, Transferencia } from '../../types/stock';

interface LineaPendiente {
  producto_id: number;
  demanda: number;
  cantidad_real: number;
  transferencias: { tipo: 'ENTRADA' | 'SALIDA'; estado: string };
}

export default function ReportesExistenciasPage() {
  const [productos, setProductos] = useState<Producto[]>([]);
  const [transferencias, setTransferencias] = useState<Transferencia[]>([]);
  const [lineasPendientes, setLineasPendientes] = useState<LineaPendiente[]>([]);
  const [cargando, setCargando] = useState(true);

  // Panel lateral de categorías (estilo Odoo)
  const [mostrarSidebar, setMostrarSidebar] = useState(true);
  const [categoriasSeleccionadas, setCategoriasSeleccionadas] = useState<string[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [soloConMovimientoOStock, setSoloConMovimientoOStock] = useState(false);

  // Ajuste rápido de inventario (lápiz inline)
  const [editandoStockId, setEditandoStockId] = useState<number | null>(null);
  const [nuevoStockValor, setNuevoStockValor] = useState('');

  const cargarDatos = async () => {
    try {
      setCargando(true);
      const [prods, trans, pendientes] = await Promise.all([
        inventarioService.listarProductos(),
        inventarioService.listarTransferencias(),
        inventarioService.listarLineasPendientes(),
      ]);
      setProductos(prods);
      setTransferencias(trans);
      setLineasPendientes(pendientes);
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    cargarDatos();
  }, []);

  const toggleCategoria = (cat: string) => {
    setCategoriasSeleccionadas((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  // Guardar ajuste rápido con el icono de lápiz (Inventario a la fecha)
  const guardarAjusteRapido = async (prod: Producto) => {
    const val = parseFloat(nuevoStockValor);
    if (Number.isNaN(val) || val < 0) {
      setEditandoStockId(null);
      return;
    }

    const { error } = await inventarioService.guardarProducto({ stock_actual: val }, prod.id);
    if (error) {
      alert('Error al ajustar existencia: ' + error.message);
    } else {
      setProductos((prev) =>
        prev.map((p) => (p.id === prod.id ? { ...p, stock_actual: val } : p))
      );
    }
    setEditandoStockId(null);
  };

  // Calcular métricas por producto (A la mano, Disponible, Entrante, Saliente, Pronosticado, Valor)
  const filasExistencias = productos.map((p) => {
    const aLaMano = Number(p.stock_actual || 0);

    let entrante = 0;
    let saliente = 0;

    for (const l of lineasPendientes) {
      if (l.producto_id === p.id) {
        const cant =
          l.cantidad_real !== null && l.cantidad_real !== undefined && Number(l.cantidad_real) > 0
            ? Number(l.cantidad_real)
            : Number(l.demanda || 0);

        if (l.transferencias?.tipo === 'ENTRADA') {
          entrante += cant;
        } else if (l.transferencias?.tipo === 'SALIDA') {
          saliente += cant;
        }
      }
    }

    const disponible = Math.max(0, aLaMano - saliente);
    const pronosticado = aLaMano + entrante - saliente;
    const valorInventario = aLaMano * Number(p.costo || 0);

    return {
      producto: p,
      aLaMano,
      disponible,
      entrante,
      saliente,
      pronosticado,
      valorInventario,
    };
  });

  // Aplicar filtros de búsqueda y categorías
  const filasFiltradas = filasExistencias.filter((f) => {
    const q = busqueda.trim().toLowerCase();
    const coincideTexto =
      !q ||
      f.producto.nombre.toLowerCase().includes(q) ||
      (f.producto.codigo_barras || '').toLowerCase().includes(q);

    const cat = f.producto.categoria || 'Sin categoría';
    const coincideCat =
      categoriasSeleccionadas.length === 0 || categoriasSeleccionadas.includes(cat);

    const coincideActividad =
      !soloConMovimientoOStock || f.aLaMano > 0 || f.entrante > 0 || f.saliente > 0;

    return coincideTexto && coincideCat && coincideActividad;
  });

  // Totales generales (de los productos filtrados)
  const totales = filasFiltradas.reduce(
    (acc, f) => ({
      aLaMano: acc.aLaMano + f.aLaMano,
      disponible: acc.disponible + f.disponible,
      entrante: acc.entrante + f.entrante,
      saliente: acc.saliente + f.saliente,
      pronosticado: acc.pronosticado + f.pronosticado,
      valor: acc.valor + f.valorInventario,
    }),
    { aLaMano: 0, disponible: 0, entrante: 0, saliente: 0, pronosticado: 0, valor: 0 }
  );

  // Valoración total global de todo el almacén
  const valorGlobalAlmacen = filasExistencias.reduce((acc, f) => acc + f.valorInventario, 0);
  const productosBajoMinimo = productos.filter(
    (p) => Number(p.stock_actual || 0) <= Number(p.stock_minimo || 0)
  ).length;

  return (
    <div className="min-h-screen bg-[#f9fafb] text-[#374151] flex flex-col">
      {/* Barra superior estilo Odoo */}
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => cargarDatos()}
            className="bg-[#714B67] hover:bg-[#5d3d54] text-white text-xs font-semibold px-3 py-1.5 rounded-xs"
          >
            Actualizar
          </button>
          <button
            type="button"
            onClick={() => setSoloConMovimientoOStock(!soloConMovimientoOStock)}
            className={`text-xs font-semibold px-3 py-1.5 rounded-xs border transition ${
              soloConMovimientoOStock
                ? 'bg-[#714B67] text-white border-[#714B67]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            Solo con existencias / tránsito
          </button>
          <h1 className="text-sm font-semibold text-slate-800 ml-1">Existencias y Valoración ⚙</h1>
        </div>

        {/* Buscador */}
        <div className="flex-1 max-w-md">
          <div className="flex items-center border border-slate-300 rounded-xs bg-white px-2.5 py-1 focus-within:border-[#017E84]">
            <span className="text-slate-400 text-xs mr-2">🔍</span>
            <input
              type="text"
              placeholder="Buscar producto o código ROB-..."
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="w-full text-xs focus:outline-none text-slate-700"
            />
            {busqueda && (
              <button
                type="button"
                onClick={() => setBusqueda('')}
                className="text-slate-400 hover:text-slate-600 text-xs ml-1"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        <span className="text-xs text-slate-500">
          {filasFiltradas.length} de {productos.length}
        </span>
      </div>

      {/* KPIs superiores resumidos */}
      <div className="px-4 pt-4 grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="bg-white border border-slate-200 p-3.5 rounded-xs shadow-2xs">
          <div className="text-slate-500 font-medium">Productos en catálogo</div>
          <div className="text-xl font-bold text-slate-800 mt-1">{productos.length}</div>
        </div>

        <div className="bg-white border border-slate-200 p-3.5 rounded-xs shadow-2xs">
          <div className="text-slate-500 font-medium">Valoración total de inventario</div>
          <div className="text-xl font-bold text-[#017E84] mt-1">
            ${valorGlobalAlmacen.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>

        <div className="bg-white border border-slate-200 p-3.5 rounded-xs shadow-2xs">
          <div className="text-slate-500 font-medium">Productos en mínimo / agotados</div>
          <div className="text-xl font-bold text-red-600 mt-1">{productosBajoMinimo}</div>
        </div>

        <div className="bg-white border border-slate-200 p-3.5 rounded-xs shadow-2xs">
          <div className="text-slate-500 font-medium">Órdenes registradas</div>
          <div className="text-xl font-bold text-[#714B67] mt-1">{transferencias.length}</div>
        </div>
      </div>

      {/* Cuerpo principal: Sidebar de Categorías (Izquierda) + Tabla de Existencias (Derecha) */}
      <div className="flex-1 p-4 flex flex-col md:flex-row gap-4 items-start">
        {/* PANEL LATERAL DE CATEGORÍAS */}
        {mostrarSidebar ? (
          <aside className="w-full md:w-60 bg-white border border-slate-200 rounded-xs p-3 text-xs shrink-0 shadow-2xs">
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-200">
              <span className="font-bold text-slate-700 flex items-center gap-1.5">
                <span className="text-[#714B67]">▼</span> CATEGORÍA
              </span>
              <button
                type="button"
                onClick={() => setMostrarSidebar(false)}
                className="text-slate-400 hover:text-slate-700 px-1"
                title="Ocultar panel"
              >
                «
              </button>
            </div>

            <div className="space-y-1.5 max-h-[62vh] overflow-y-auto pr-1">
              <label className="flex items-center gap-2 cursor-pointer py-0.5 hover:text-[#017E84]">
                <input
                  type="checkbox"
                  checked={categoriasSeleccionadas.length === 0}
                  onChange={() => setCategoriasSeleccionadas([])}
                  className="accent-[#714B67]"
                />
                <span className={categoriasSeleccionadas.length === 0 ? 'font-semibold text-slate-900' : ''}>
                  Todas ({productos.length})
                </span>
              </label>

              {CATEGORIAS_ROBLES.map((cat) => {
                const count = productos.filter((p) => (p.categoria || '01 INSUMOS') === cat).length;
                const checked = categoriasSeleccionadas.includes(cat);
                return (
                  <label
                    key={cat}
                    className="flex items-center justify-between gap-2 cursor-pointer py-0.5 hover:text-[#017E84]"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCategoria(cat)}
                        className="accent-[#714B67]"
                      />
                      <span className={`truncate ${checked ? 'font-semibold text-[#714B67]' : ''}`}>
                        {cat}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400 shrink-0">{count}</span>
                  </label>
                );
              })}
            </div>
          </aside>
        ) : (
          <button
            type="button"
            onClick={() => setMostrarSidebar(true)}
            className="bg-white border border-slate-200 px-2.5 py-2 rounded-xs text-xs font-semibold text-slate-600 hover:bg-slate-50 shadow-2xs"
            title="Mostrar filtro de categorías"
          >
            » Categorías
          </button>
        )}

        {/* TABLA DE EXISTENCIAS */}
        <div className="flex-1 w-full bg-white border border-slate-200 rounded-xs overflow-x-auto shadow-2xs">
          {cargando ? (
            <div className="p-6 text-xs text-slate-500">Calculando existencias y movimientos en tránsito...</div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 font-semibold">
                  <th className="py-2.5 px-3">Producto</th>
                  <th className="py-2.5 px-3 text-right">A la mano</th>
                  <th className="py-2.5 px-2 w-8"></th>
                  <th className="py-2.5 px-3 text-right">Disponible</th>
                  <th className="py-2.5 px-3 text-right text-[#017E84]">Entrante</th>
                  <th className="py-2.5 px-3 text-right text-amber-700">Saliente</th>
                  <th className="py-2.5 px-3 text-right">Pronosticado</th>
                  <th className="py-2.5 px-3 text-right">Valor ($)</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {filasFiltradas.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-slate-400">
                      No hay productos que coincidan con los filtros actuales.
                    </td>
                  </tr>
                ) : (
                  filasFiltradas.map((f) => {
                    const p = f.producto;
                    const editandoEste = editandoStockId === p.id;
                    const pronosticoNegativo = f.pronosticado < 0;

                    return (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="py-2 px-3">
                          <span className="font-mono text-[11px] text-slate-500 mr-1.5">
                            [{p.codigo_barras}]
                          </span>
                          <span className="font-medium text-slate-800">{p.nombre}</span>
                          <span className="ml-1.5 text-[11px] text-slate-400">
                            ({p.unidad_medida})
                          </span>
                        </td>

                        {/* A la mano */}
                        <td className="py-2 px-3 text-right font-semibold text-slate-800">
                          {editandoEste ? (
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              autoFocus
                              value={nuevoStockValor}
                              onFocus={(e) => e.target.select()}
                              onChange={(e) => setNuevoStockValor(e.target.value)}
                              onBlur={() => guardarAjusteRapido(p)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') guardarAjusteRapido(p);
                                if (e.key === 'Escape') setEditandoStockId(null);
                              }}
                              className="w-20 border border-[#017E84] rounded-xs px-1.5 py-0.5 text-right bg-white focus:outline-none"
                            />
                          ) : (
                            f.aLaMano.toFixed(2)
                          )}
                        </td>

                        {/* Icono lápiz para ajuste directo de inventario */}
                        <td className="py-2 px-1 text-center">
                          {!editandoEste && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditandoStockId(p.id);
                                setNuevoStockValor(String(f.aLaMano));
                              }}
                              title="Ajustar existencia física (Conteo rápido)"
                              className="text-[#017E84] hover:text-[#015c61] text-xs"
                            >
                              ✎
                            </button>
                          )}
                        </td>

                        {/* Disponible */}
                        <td className="py-2 px-3 text-right text-slate-700">
                          {f.disponible.toFixed(2)}
                        </td>

                        {/* Entrante */}
                        <td className="py-2 px-3 text-right font-medium text-[#017E84]">
                          {f.entrante > 0 ? `+${f.entrante.toFixed(2)}` : '0.00'}
                        </td>

                        {/* Saliente */}
                        <td className="py-2 px-3 text-right font-medium text-amber-700">
                          {f.saliente > 0 ? f.saliente.toFixed(2) : '0.00'}
                        </td>

                        {/* Pronosticado */}
                        <td
                          className={`py-2 px-3 text-right font-bold ${
                            pronosticoNegativo ? 'text-red-600' : 'text-slate-800'
                          }`}
                        >
                          {f.pronosticado.toFixed(2)}
                        </td>

                        {/* Valor monetario */}
                        <td className="py-2 px-3 text-right text-slate-600">
                          ${f.valorInventario.toFixed(2)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>

              {/* Fila de totales al pie estilo Odoo */}
              {filasFiltradas.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold text-slate-800">
                    <td className="py-2.5 px-3">Total ({filasFiltradas.length} productos)</td>
                    <td className="py-2.5 px-3 text-right">{totales.aLaMano.toFixed(2)}</td>
                    <td></td>
                    <td className="py-2.5 px-3 text-right">{totales.disponible.toFixed(2)}</td>
                    <td className="py-2.5 px-3 text-right text-[#017E84]">
                      {totales.entrante.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-amber-700">
                      {totales.saliente.toFixed(2)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right ${
                        totales.pronosticado < 0 ? 'text-red-600' : 'text-slate-800'
                      }`}
                    >
                      {totales.pronosticado.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-[#017E84]">
                      ${totales.valor.toFixed(2)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          )}
        </div>
      </div>
    </div>
  );
}