'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import {
  finalizarCargaGlobal,
  guardarCache,
  iniciarCargaGlobal,
  obtenerCache,
} from '../../../lib/cache';
import { SkeletonFilasTabla } from '../../../components/SkeletonTabla';
import { inventarioService } from '../../../services/stockService';
import { HistorialPrecio, Perfil, Producto } from '../../../types/stock';

type FiltroLista = 'TODOS' | 'COMPRA' | 'VENTA' | 'E33';

interface ResumenProductoPrecio {
  producto_id: number;
  codigo_barras: string;
  nombre: string;
  ultima_fecha: string;
  total_movimientos: number;
  costo_anterior: number | null;
  costo_actual: number;
  e33_anterior: number | null;
  e33_actual: number;
  venta_anterior: number | null;
  venta_actual: number;
  ultimo_motivo: string;
  ultimo_usuario: string;
}

function HistorialPreciosContenido() {
  const [perfil, setPerfil] = useState<Perfil | null>(() => obtenerCache<Perfil>('perfil_actual'));
  const [productos, setProductos] = useState<Producto[]>(
    () => obtenerCache<Producto[]>('productos') || []
  );
  const [historial, setHistorial] = useState<HistorialPrecio[]>(
    () => obtenerCache<HistorialPrecio[]>('historial_precios') || []
  );
  const [cargando, setCargando] = useState(() => !obtenerCache<HistorialPrecio[]>('historial_precios'));

  const [productoFiltro, setProductoFiltro] = useState<string>('TODOS');
  const [busqueda, setBusqueda] = useState('');
  const [filtroLista, setFiltroLista] = useState<FiltroLista>('TODOS');

  useEffect(() => {
    const cargar = async () => {
      iniciarCargaGlobal();
      try {
        const [{ perfil: p }, prods, hist] = await Promise.all([
          inventarioService.obtenerSesionYPerfil(),
          inventarioService.listarProductos(),
          inventarioService.listarHistorialPrecios(),
        ]);
        const histTipado = hist as HistorialPrecio[];
        setPerfil(p);
        setProductos(prods);
        setHistorial(histTipado);
        if (p) guardarCache('perfil_actual', p);
        guardarCache('productos', prods);
        guardarCache('historial_precios', histTipado);
      } finally {
        setCargando(false);
        finalizarCargaGlobal();
      }
    };
    cargar();
  }, []);

  // Vista consolidada: 1 sola fila por producto con su último ajuste en cada lista
  const resumenPorProducto = useMemo(() => {
    const mapa = new Map<number, HistorialPrecio[]>();

    historial.forEach((h) => {
      const lista = mapa.get(h.producto_id) || [];
      lista.push(h);
      mapa.set(h.producto_id, lista);
    });

    const resumenes: ResumenProductoPrecio[] = [];

    mapa.forEach((regs, prodId) => {
      // regs ya viene ordenado del más reciente al más antiguo
      const ultimo = regs[0];

      const encontrarCambioReciente = (
        getNuevo: (r: HistorialPrecio) => number,
        getAnt: (r: HistorialPrecio) => number | null
      ) => {
        const actual = getNuevo(ultimo);
        for (const r of regs) {
          const ant = getAnt(r);
          const nvo = getNuevo(r);
          if (ant !== null && Number(ant) !== Number(nvo)) {
            return { anterior: Number(ant), actual };
          }
        }
        return { anterior: null, actual };
      };

      const comp = encontrarCambioReciente(
        (r) => Number(r.costo_nuevo || 0),
        (r) => r.costo_anterior
      );
      const e33 = encontrarCambioReciente(
        (r) => Number(r.precio_est33_nuevo || 0),
        (r) => r.precio_est33_anterior
      );
      const venta = encontrarCambioReciente(
        (r) => Number(r.precio_otros_nuevo || 0),
        (r) => r.precio_otros_anterior
      );

      resumenes.push({
        producto_id: prodId,
        codigo_barras: ultimo.productos?.codigo_barras || 'S/C',
        nombre: ultimo.productos?.nombre || 'Producto',
        ultima_fecha: ultimo.created_at,
        total_movimientos: regs.length,
        costo_anterior: comp.anterior,
        costo_actual: comp.actual,
        e33_anterior: e33.anterior,
        e33_actual: e33.actual,
        venta_anterior: venta.anterior,
        venta_actual: venta.actual,
        ultimo_motivo: ultimo.motivo,
        ultimo_usuario: ultimo.usuario_email,
      });
    });

    return resumenes.sort(
      (a, b) => new Date(b.ultima_fecha).getTime() - new Date(a.ultima_fecha).getTime()
    );
  }, [historial]);

  // Filtrado para la tabla consolidada (1 línea por producto)
  const resumenFiltrado = useMemo(() => {
    const q = busqueda.trim().toLowerCase();

    return resumenPorProducto.filter((item) => {
      if (q) {
        const match =
          item.nombre.toLowerCase().includes(q) ||
          item.codigo_barras.toLowerCase().includes(q) ||
          item.ultimo_usuario.toLowerCase().includes(q);
        if (!match) return false;
      }

      if (filtroLista === 'COMPRA') {
        return item.costo_anterior !== null && item.costo_anterior !== item.costo_actual;
      }
      if (filtroLista === 'VENTA') {
        return item.venta_anterior !== null && item.venta_anterior !== item.venta_actual;
      }
      if (filtroLista === 'E33') {
        return item.e33_anterior !== null && item.e33_anterior !== item.e33_actual;
      }

      return true;
    });
  }, [resumenPorProducto, busqueda, filtroLista]);

  // Registros detallados cuando entras a un producto en específico
  const detalleProductoSeleccionado = useMemo(() => {
    if (productoFiltro === 'TODOS') return [];
    const q = busqueda.trim().toLowerCase();

    return historial.filter((h) => {
      if (String(h.producto_id) !== productoFiltro) return false;

      if (q) {
        const usuario = (h.usuario_email || '').toLowerCase();
        const motivo = (h.motivo || '').toLowerCase();
        if (!usuario.includes(q) && !motivo.includes(q)) return false;
      }

      if (filtroLista === 'COMPRA') {
        return h.costo_anterior === null || Number(h.costo_anterior) !== Number(h.costo_nuevo);
      }
      if (filtroLista === 'VENTA') {
        return (
          h.precio_otros_anterior === null ||
          Number(h.precio_otros_anterior) !== Number(h.precio_otros_nuevo)
        );
      }
      if (filtroLista === 'E33') {
        return (
          h.precio_est33_anterior === null ||
          Number(h.precio_est33_anterior) !== Number(h.precio_est33_nuevo)
        );
      }

      return true;
    });
  }, [historial, productoFiltro, busqueda, filtroLista]);

  const serieGraficaProducto = useMemo(() => {
    if (productoFiltro === 'TODOS') return [];
    return [...detalleProductoSeleccionado].reverse();
  }, [detalleProductoSeleccionado, productoFiltro]);

  const exportarCSV = () => {
    if (productoFiltro === 'TODOS') {
      const headers = [
        'Ultima Actualizacion',
        'Codigo',
        'Producto',
        'Costo Anterior',
        'Costo Actual',
        'E33 Anterior',
        'E33 Actual',
        'Venta Normal Anterior',
        'Venta Normal Actual',
        'Total Ajustes',
        'Usuario',
      ];
      const rows = resumenFiltrado.map((r) => [
        new Date(r.ultima_fecha).toLocaleString('es-MX'),
        r.codigo_barras,
        `"${r.nombre.replace(/"/g, '""')}"`,
        r.costo_anterior ?? '',
        r.costo_actual,
        r.e33_anterior ?? '',
        r.e33_actual,
        r.venta_anterior ?? '',
        r.venta_actual,
        r.total_movimientos,
        r.ultimo_usuario,
      ]);
      const csv = '\uFEFF' + [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `resumen_precios_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }

    const headers = [
      'Fecha',
      'Codigo',
      'Producto',
      'Costo Anterior',
      'Costo Nuevo',
      'E33 Anterior',
      'E33 Nuevo',
      'Venta Normal Anterior',
      'Venta Normal Nueva',
      'Motivo',
      'Usuario',
    ];
    const rows = detalleProductoSeleccionado.map((h) => [
      new Date(h.created_at).toLocaleString('es-MX'),
      h.productos?.codigo_barras || '',
      `"${(h.productos?.nombre || '').replace(/"/g, '""')}"`,
      h.costo_anterior ?? '',
      h.costo_nuevo,
      h.precio_est33_anterior ?? '',
      h.precio_est33_nuevo,
      h.precio_otros_anterior ?? '',
      h.precio_otros_nuevo,
      `"${h.motivo}"`,
      h.usuario_email,
    ]);
    const csv = '\uFEFF' + [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `detalle_precios_producto_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderCeldaCambio = (
    anterior: number | null,
    nuevo: number,
    colorTexto: string,
    esVistaConsolidada = false
  ) => {
    const valNuevo = Number(nuevo || 0);
    if (anterior === null || anterior === undefined) {
      return (
        <div className="text-right">
          <span className={`font-bold ${esVistaConsolidada ? 'text-slate-700' : colorTexto}`}>
            ${valNuevo.toFixed(2)}
          </span>
          {!esVistaConsolidada && (
            <span className="block text-[10px] text-slate-400">Inicial</span>
          )}
        </div>
      );
    }

    const valAnt = Number(anterior);
    const diff = valNuevo - valAnt;
    const pct = valAnt > 0 ? (diff / valAnt) * 100 : 0;

    if (diff === 0) {
      return <span className="text-slate-400">${valNuevo.toFixed(2)}</span>;
    }

    return (
      <div className="text-right">
        <div className="text-[11px] text-slate-400 line-through">${valAnt.toFixed(2)}</div>
        <div className={`font-bold ${colorTexto}`}>${valNuevo.toFixed(2)}</div>
        <div
          className={`text-[10px] font-semibold ${
            diff > 0 ? 'text-rose-600' : 'text-emerald-600'
          }`}
        >
          {diff > 0 ? `▲ +$${diff.toFixed(2)}` : `▼ -$${Math.abs(diff).toFixed(2)}`} (
          {pct > 0 ? `+${pct.toFixed(1)}%` : `${pct.toFixed(1)}%`})
        </div>
      </div>
    );
  };

  if (!cargando && perfil && perfil.rol !== 'admin') {
    return (
      <div className="p-6 text-xs text-red-600 font-semibold">
        Acceso restringido. Solo administradores pueden consultar el histórico de costos y precios.
      </div>
    );
  }

  const productoActivoObj =
    productoFiltro !== 'TODOS'
      ? productos.find((p) => String(p.id) === productoFiltro)
      : null;

  return (
    <div className="min-h-screen bg-[#F2F2F2] text-[#0D0D0D] flex flex-col">
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Cabecera */}
        <div className="roal-card p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {productoFiltro !== 'TODOS' && (
                <button
                  type="button"
                  onClick={() => {
                    setProductoFiltro('TODOS');
                    setBusqueda('');
                  }}
                  className="bg-[#F2F2F2] hover:bg-[#F2CA50]/25 text-[#0D0D0D] font-semibold px-3 py-1.5 rounded-xl transition-colors"
                >
                  ← Ver todos
                </button>
              )}
              <div>
                <h1 className="text-lg font-bold text-[#0D0D0D] tracking-tight">
                  {productoActivoObj
                    ? `Histórico: [${productoActivoObj.codigo_barras}] ${productoActivoObj.nombre}`
                    : 'Histórico de Precios'}
                </h1>
                <p className="text-[11px] text-neutral-500">
                  Comparativa histórica de Compra (Costo), Estación 33 y Venta Normal
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={exportarCSV}
              className="roal-btn-primary px-4 py-2 cursor-pointer"
            >
              ⬇ Exportar Excel (CSV)
            </button>
          </div>

          {/* Filtros */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-neutral-100">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <select
                aria-label="Filtrar por producto"
                value={productoFiltro}
                onChange={(e) => setProductoFiltro(e.target.value)}
                className="border border-neutral-200 rounded-xl px-3 py-2 bg-[#FEFEFE] font-semibold text-[#0D0D0D] max-w-xs focus-visible:border-[#BF8B2A] focus-visible:outline-none"
              >
                <option value="TODOS">Todos los productos ({resumenPorProducto.length})</option>
                {productos.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    [{p.codigo_barras}] {p.nombre}
                  </option>
                ))}
              </select>

              <input
                type="search"
                aria-label="Buscar en histórico de precios"
                placeholder={
                  productoFiltro === 'TODOS'
                    ? 'Buscar producto, código o usuario…'
                    : 'Filtrar por motivo o usuario…'
                }
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className="border border-neutral-200 bg-[#FEFEFE] rounded-xl px-3 py-2 min-w-[210px] focus-visible:border-[#BF8B2A] focus-visible:outline-none"
              />

              <div className="flex items-center bg-[#F2F2F2] p-0.5 rounded-xl">
                {(
                  [
                    { id: 'TODOS', label: 'Todos los cambios' },
                    { id: 'COMPRA', label: 'Compra (Costo)' },
                    { id: 'VENTA', label: 'Venta Normal' },
                    { id: 'E33', label: 'Estación 33' },
                  ] as { id: FiltroLista; label: string }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFiltroLista(tab.id)}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                      filtroLista === tab.id
                        ? 'bg-[#0D0D0D] text-[#F2CA50] shadow-xs'
                        : 'text-neutral-600 hover:text-[#0D0D0D]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="text-[11px] text-neutral-500 tabular-nums">
              {productoFiltro === 'TODOS' ? (
                <>
                  <strong className="text-[#0D0D0D]">{resumenFiltrado.length}</strong> productos
                </>
              ) : (
                <>
                  <strong className="text-[#0D0D0D]">{detalleProductoSeleccionado.length}</strong> movimientos
                </>
              )}
            </div>
          </div>
        </div>

        {/* === MODO 1: LISTADO GENERAL CONSOLIDADO (1 LÍNEA POR PRODUCTO) === */}
        {productoFiltro === 'TODOS' ? (
          <div className="roal-card overflow-x-auto">
            <div className="px-4 py-2.5 bg-[#F2F2F2]/60 border-b border-neutral-100 text-[11px] text-neutral-500">
              Cada producto se muestra en una sola línea con su último ajuste en Compra, Estación 33 y Venta Normal. Haz clic en un producto para ver su gráfica y bitácora completa.
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-100 text-neutral-500 font-semibold">
                  <th className="py-3 px-4">Último cambio</th>
                  <th className="py-3 px-4">Producto</th>
                  <th className="py-3 px-4 text-right text-[#0D0D0D]">Compra (Costo)</th>
                  <th className="py-3 px-4 text-right text-[#BF8B2A]">Estación 33</th>
                  <th className="py-3 px-4 text-right text-emerald-700">Venta Normal</th>
                  <th className="py-3 px-4 text-right">Margen E33 / Venta</th>
                  <th className="py-3 px-4">Historial / Usuario</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cargando && historial.length === 0 ? (
                  <SkeletonFilasTabla columnas={7} filas={8} />
                ) : resumenFiltrado.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      No hay productos con cambios registrados bajo este filtro.
                    </td>
                  </tr>
                ) : (
                  resumenFiltrado.map((item) => {
                    const margenE33 =
                      item.e33_actual > 0
                        ? ((item.e33_actual - item.costo_actual) / item.e33_actual) * 100
                        : 0;
                    const margenVenta =
                      item.venta_actual > 0
                        ? ((item.venta_actual - item.costo_actual) / item.venta_actual) * 100
                        : 0;

                    return (
                      <tr
                        key={item.producto_id}
                        onClick={() => setProductoFiltro(String(item.producto_id))}
                        title="Clic para abrir el historial y gráfica de este producto"
                        className="hover:bg-teal-50/50 cursor-pointer transition"
                      >
                        <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                          {new Date(item.ultima_fecha).toLocaleString('es-MX', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-mono text-[11px] text-slate-400">
                            {item.codigo_barras}
                          </div>
                          <div className="font-semibold text-slate-800">{item.nombre}</div>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {renderCeldaCambio(
                            item.costo_anterior,
                            item.costo_actual,
                            'text-[#714B67]',
                            true
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {renderCeldaCambio(
                            item.e33_anterior,
                            item.e33_actual,
                            'text-amber-700',
                            true
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {renderCeldaCambio(
                            item.venta_anterior,
                            item.venta_actual,
                            'text-[#017E84]',
                            true
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right text-[11px]">
                          <div className="text-amber-700 font-semibold">
                            E33: {margenE33.toFixed(1)}%
                          </div>
                          <div className="text-[#017E84] font-semibold">
                            Venta: {margenVenta.toFixed(1)}%
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-[11px]">
                          <span className="inline-block bg-slate-100 text-slate-700 font-semibold px-2 py-0.5 rounded-xs mb-0.5">
                            {item.total_movimientos}{' '}
                            {item.total_movimientos === 1 ? 'registro' : 'registros'} ›
                          </span>
                          <div className="text-slate-400 truncate max-w-[160px]">
                            {item.ultimo_usuario}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          /* === MODO 2: DETALLE CRONOLÓGICO Y GRÁFICA DE UN PRODUCTO === */
          <>
            {serieGraficaProducto.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xs p-5 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                  <div>
                    <h2 className="text-sm font-bold text-slate-800">
                      Evolución comparativa de precios
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Comparativa histórica entre Costo de Compra, Venta Normal y Tarifa Estación 33.
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-xs font-semibold">
                    <span className="flex items-center gap-1.5 text-[#714B67]">
                      <span className="w-3 h-3 rounded-xs bg-[#714B67] inline-block" /> Compra
                    </span>
                    <span className="flex items-center gap-1.5 text-[#017E84]">
                      <span className="w-3 h-3 rounded-xs bg-[#017E84] inline-block" /> Venta Normal
                    </span>
                    <span className="flex items-center gap-1.5 text-amber-600">
                      <span className="w-3 h-3 rounded-xs bg-amber-600 inline-block" /> Estación 33
                    </span>
                  </div>
                </div>

                {(() => {
                  const ancho = Math.max(serieGraficaProducto.length * 140, 620);
                  const alto = 230;
                  const padX = 55;
                  const padY = 28;
                  const todosValores = serieGraficaProducto.flatMap((s) => [
                    Number(s.costo_nuevo || 0),
                    Number(s.precio_otros_nuevo || 0),
                    Number(s.precio_est33_nuevo || 0),
                  ]);
                  const maxVal = Math.max(...todosValores, 1);

                  const mapearPuntos = (selector: (s: HistorialPrecio) => number) =>
                    serieGraficaProducto.map((s, i) => {
                      const val = selector(s);
                      const x =
                        serieGraficaProducto.length === 1
                          ? ancho / 2
                          : padX + (i * (ancho - padX * 2)) / (serieGraficaProducto.length - 1);
                      const y = alto - padY - (val / maxVal) * (alto - padY * 2);
                      return {
                        x,
                        y,
                        val,
                        fecha: new Date(s.created_at).toLocaleDateString('es-MX'),
                      };
                    });

                  const ptsCompra = mapearPuntos((s) => Number(s.costo_nuevo || 0));
                  const ptsVenta = mapearPuntos((s) => Number(s.precio_otros_nuevo || 0));
                  const ptsE33 = mapearPuntos((s) => Number(s.precio_est33_nuevo || 0));

                  const toPath = (pts: { x: number; y: number }[]) =>
                    pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');

                  return (
                    <div className="overflow-x-auto">
                      <svg viewBox={`0 0 ${ancho} ${alto + 25}`} className="w-full h-64">
                        {[0, 0.5, 1].map((r) => {
                          const yG = alto - padY - r * (alto - padY * 2);
                          return (
                            <g key={r}>
                              <line
                                x1={padX - 10}
                                y1={yG}
                                x2={ancho - padX + 10}
                                y2={yG}
                                stroke="#e2e8f0"
                                strokeDasharray="3 3"
                              />
                              <text
                                x={padX - 14}
                                y={yG + 4}
                                textAnchor="end"
                                className="fill-slate-400 text-[10px]"
                              >
                                ${(maxVal * r).toFixed(0)}
                              </text>
                            </g>
                          );
                        })}

                        {ptsVenta.length > 1 && (
                          <path d={toPath(ptsVenta)} fill="none" stroke="#017E84" strokeWidth="2.5" />
                        )}
                        {ptsE33.length > 1 && (
                          <path d={toPath(ptsE33)} fill="none" stroke="#d97706" strokeWidth="2.5" />
                        )}
                        {ptsCompra.length > 1 && (
                          <path d={toPath(ptsCompra)} fill="none" stroke="#714B67" strokeWidth="2.5" />
                        )}

                        {ptsVenta.map((p, i) => (
                          <g key={`v-${i}`}>
                            <circle cx={p.x} cy={p.y} r="4" fill="#017E84" />
                            <text
                              x={p.x}
                              y={p.y - 8}
                              textAnchor="middle"
                              className="fill-[#017E84] text-[10px] font-bold"
                            >
                              ${p.val.toFixed(0)}
                            </text>
                            <text
                              x={p.x}
                              y={alto - 6}
                              textAnchor="middle"
                              className="fill-slate-500 text-[10px]"
                            >
                              {p.fecha}
                            </text>
                          </g>
                        ))}

                        {ptsE33.map((p, i) => (
                          <circle key={`e-${i}`} cx={p.x} cy={p.y} r="4" fill="#d97706" />
                        ))}

                        {ptsCompra.map((p, i) => (
                          <g key={`c-${i}`}>
                            <circle cx={p.x} cy={p.y} r="4" fill="#714B67" />
                            <text
                              x={p.x}
                              y={p.y + 14}
                              textAnchor="middle"
                              className="fill-[#714B67] text-[10px] font-bold"
                            >
                              ${p.val.toFixed(0)}
                            </text>
                          </g>
                        ))}
                      </svg>
                    </div>
                  );
                })()}
              </div>
            )}

            <div className="bg-white border border-slate-200 rounded-xs shadow-2xs overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 font-semibold">
                    <th className="py-2.5 px-3">Fecha y hora</th>
                    <th className="py-2.5 px-3">Producto</th>
                    <th className="py-2.5 px-3 text-right text-[#714B67]">Compra (Costo)</th>
                    <th className="py-2.5 px-3 text-right text-amber-700">Estación 33</th>
                    <th className="py-2.5 px-3 text-right text-[#017E84]">Venta Normal</th>
                    <th className="py-2.5 px-3 text-right">Margen E33 / Venta</th>
                    <th className="py-2.5 px-3">Motivo / Usuario</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cargando && historial.length === 0 ? (
                    <SkeletonFilasTabla columnas={7} filas={6} />
                  ) : (
                    detalleProductoSeleccionado.map((h) => {
                    const costo = Number(h.costo_nuevo || 0);
                    const e33 = Number(h.precio_est33_nuevo || 0);
                    const venta = Number(h.precio_otros_nuevo || 0);
                    const margenE33 = e33 > 0 ? ((e33 - costo) / e33) * 100 : 0;
                    const margenVenta = venta > 0 ? ((venta - costo) / venta) * 100 : 0;

                    return (
                      <tr key={h.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                          {new Date(h.created_at).toLocaleString('es-MX', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-mono text-[11px] text-slate-400">
                            {h.productos?.codigo_barras}
                          </div>
                          <div className="font-semibold text-slate-800">{h.productos?.nombre}</div>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {renderCeldaCambio(h.costo_anterior, h.costo_nuevo, 'text-[#714B67]')}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {renderCeldaCambio(
                            h.precio_est33_anterior,
                            h.precio_est33_nuevo,
                            'text-amber-700'
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {renderCeldaCambio(
                            h.precio_otros_anterior,
                            h.precio_otros_nuevo,
                            'text-[#017E84]'
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right text-[11px]">
                          <div className="text-amber-700 font-semibold">
                            E33: {margenE33.toFixed(1)}%
                          </div>
                          <div className="text-[#017E84] font-semibold">
                            Venta: {margenVenta.toFixed(1)}%
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-[11px] text-slate-500">
                          <div className="font-medium text-slate-700">{h.motivo}</div>
                          <div>{h.usuario_email}</div>
                        </td>
                      </tr>
                    );
                  })
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function HistorialPreciosPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#f9fafb] text-[#374151]">
          <div className="bg-white border-b border-slate-200 px-4 py-2.5 text-xs">
            <h1 className="text-[15px] font-semibold text-slate-800">
              Histórico de Precios (Compra, Venta y Estación 33)
            </h1>
          </div>
          <div className="p-4 max-w-7xl w-full mx-auto">
            <div className="bg-white border border-slate-200 rounded-xs shadow-2xs overflow-x-auto">
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-slate-100">
                  <SkeletonFilasTabla columnas={7} filas={8} />
                </tbody>
              </table>
            </div>
          </div>
        </div>
      }
    >
      <HistorialPreciosContenido />
    </Suspense>
  );
}