'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  finalizarCargaGlobal,
  guardarCache,
  iniciarCargaGlobal,
  invalidarCache,
  obtenerCache,
} from '../../../lib/cache';
import { SkeletonFilasTabla } from '../../../components/SkeletonTabla';
import { CATEGORIAS_ROBLES, inventarioService } from '../../../services/stockService';
import { AjusteInventario, InputLineaAjuste, Perfil, Producto } from '../../../types/stock';

const MOTIVOS_AJUSTE = [
  'Conteo físico',
  'Merma',
  'Caducidad',
  'Corrección',
  'Daño / Rotura',
  'Otro',
] as const;

function PadFirmaAjuste({
  firmaGuardada,
  onGuardarFirma,
  disabled,
}: {
  firmaGuardada: string;
  onGuardarFirma: (dataUrl: string) => void;
  disabled?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dibujando = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (firmaGuardada) {
      const img = new window.Image();
      img.onload = () => ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      img.src = firmaGuardada;
    }
  }, [firmaGuardada]);

  const obtenerCoords = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>
  ) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;

    if ('touches' in e) {
      return {
        x: (e.touches[0].clientX - rect.left) * scaleX,
        y: (e.touches[0].clientY - rect.top) * scaleY,
      };
    }
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const iniciarTrazo = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>
  ) => {
    if (disabled) return;
    dibujando.current = true;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = obtenerCoords(e);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const moverTrazo = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>
  ) => {
    if (!dibujando.current || disabled) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = obtenerCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const terminarTrazo = () => {
    if (!dibujando.current || disabled) return;
    dibujando.current = false;
    const canvas = canvasRef.current;
    if (canvas) {
      onGuardarFirma(canvas.toDataURL('image/png'));
    }
  };

  const limpiar = () => {
    if (disabled) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      onGuardarFirma('');
    }
  };

  return (
    <div className="border border-neutral-200 rounded-xl p-3.5 bg-[#F2F2F2]/60 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold uppercase tracking-wide text-[#0D0D0D]">
          Firma Digital del Administrador *
        </span>
        <button
          type="button"
          disabled={disabled}
          onClick={limpiar}
          className="text-[11px] text-[#BF8B2A] hover:text-[#0D0D0D] hover:underline font-semibold disabled:opacity-40"
        >
          Limpiar firma
        </button>
      </div>

      <canvas
        ref={canvasRef}
        width={420}
        height={130}
        onMouseDown={iniciarTrazo}
        onMouseMove={moverTrazo}
        onMouseUp={terminarTrazo}
        onMouseLeave={terminarTrazo}
        onTouchStart={iniciarTrazo}
        onTouchMove={moverTrazo}
        onTouchEnd={terminarTrazo}
        className={`w-full h-32 bg-[#FEFEFE] border border-dashed border-neutral-300 rounded-xl touch-none ${
          disabled ? 'cursor-default opacity-80' : 'cursor-crosshair'
        }`}
      />
      <p className="text-[10px] text-neutral-500">
        Dibuja tu firma con mouse o pantalla táctil para autorizar el ajuste.
      </p>
    </div>
  );
}

function AjustesInventarioContenido() {
  const router = useRouter();

  const [perfil, setPerfil] = useState<Perfil | null>(() => obtenerCache<Perfil>('perfil_actual'));
  const [productos, setProductos] = useState<Producto[]>(
    () => obtenerCache<Producto[]>('productos') || []
  );
  const [ajustes, setAjustes] = useState<AjusteInventario[]>(
    () => obtenerCache<AjusteInventario[]>('ajustes') || []
  );
  const [cargando, setCargando] = useState(
    () => !(obtenerCache<Perfil>('perfil_actual') && obtenerCache<Producto[]>('productos'))
  );

  const [tab, setTab] = useState<'nuevo' | 'historial'>('nuevo');
  const [busqueda, setBusqueda] = useState('');
  const [categoriaFiltro, setCategoriaFiltro] = useState('TODAS');
  const [soloConCambios, setSoloConCambios] = useState(false);

  // Mapa productoId -> string escrito por el administrador en "Cantidad real contada"
  const [conteos, setConteos] = useState<Record<number, string>>({});
  const [motivo, setMotivo] = useState<string>('Conteo físico');
  const [notas, setNotas] = useState('');
  const [firmaBase64, setFirmaBase64] = useState('');
  const [aplicando, setAplicando] = useState(false);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(null);

  // Fecha/hora cliente evaluada únicamente tras montar (regla Next.js 16)
  const [fechaHoraTexto, setFechaHoraTexto] = useState('');

  // Modal de detalle de historial
  const [ajusteSeleccionado, setAjusteSeleccionado] = useState<AjusteInventario | null>(null);

  const esAdmin = perfil?.rol === 'admin';

  const cargarTodo = async (conservarAviso = false) => {
    iniciarCargaGlobal();
    try {
      const [{ perfil: p }, prods, histRes] = await Promise.all([
        inventarioService.obtenerSesionYPerfil(),
        inventarioService.listarProductos(),
        inventarioService.listarAjustesInventario(),
      ]);

      setPerfil(p);
      setProductos(prods);
      setAjustes(histRes.data);

      if (p) guardarCache('perfil_actual', p);
      guardarCache('productos', prods);
      if (!histRes.error) {
        guardarCache('ajustes', histRes.data);
      } else if (!conservarAviso) {
        setAviso({
          tipo: 'err',
          texto: `No se pudo cargar el historial de ajustes (${histRes.error}). Verifica los permisos GRANT SELECT en Supabase ejecutando supabase/ajustes_inventario_rls.sql.`,
        });
      }
    } catch (err) {
      console.error('Error al cargar módulo de ajustes:', err);
    } finally {
      setCargando(false);
      finalizarCargaGlobal();
    }
  };

  useEffect(() => {
    let cancelado = false;
    const actualizarReloj = () => {
      if (!cancelado) {
        setFechaHoraTexto(
          new Date().toLocaleString('es-MX', {
            dateStyle: 'medium',
            timeStyle: 'short',
          })
        );
      }
    };

    const initTimer = setTimeout(actualizarReloj, 0);
    const timer = setInterval(actualizarReloj, 30000);

    const sincronizarInicial = async () => {
      iniciarCargaGlobal();
      try {
        const [{ perfil: p }, prods, histRes] = await Promise.all([
          inventarioService.obtenerSesionYPerfil(),
          inventarioService.listarProductos(),
          inventarioService.listarAjustesInventario(),
        ]);
        if (cancelado) return;
        setPerfil(p);
        setProductos(prods);
        setAjustes(histRes.data);
        if (p) guardarCache('perfil_actual', p);
        guardarCache('productos', prods);
        if (!histRes.error) {
          guardarCache('ajustes', histRes.data);
        } else {
          setAviso({
            tipo: 'err',
            texto: `No se pudo cargar el historial de ajustes (${histRes.error}). Verifica los permisos GRANT SELECT en Supabase ejecutando supabase/ajustes_inventario_rls.sql.`,
          });
        }
      } catch (err) {
        console.error('Error al cargar módulo de ajustes:', err);
      } finally {
        if (!cancelado) setCargando(false);
        finalizarCargaGlobal();
      }
    };

    void sincronizarInicial();
    const manejarEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAjusteSeleccionado(null);
    };
    window.addEventListener('keydown', manejarEscape);
    return () => {
      cancelado = true;
      clearTimeout(initTimer);
      clearInterval(timer);
      window.removeEventListener('keydown', manejarEscape);
    };
  }, []);

  const lineasModificadas = useMemo(() => {
    const lista: {
      producto: Producto;
      stockTeorico: number;
      stockContado: number;
      diferencia: number;
    }[] = [];

    for (const p of productos) {
      const raw = conteos[p.id];
      if (raw === undefined || raw.trim() === '') continue;
      const num = parseFloat(raw);
      if (Number.isNaN(num) || num < 0) continue;

      const stockTeorico = Number(p.stock_actual || 0);
      const stockContado = Number(num.toFixed(4));
      const diferencia = Number((stockContado - stockTeorico).toFixed(4));
      if (diferencia !== 0) {
        lista.push({ producto: p, stockTeorico, stockContado, diferencia });
      }
    }

    return lista;
  }, [productos, conteos]);

  const productosVisibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return productos.filter((p) => {
      const matchTexto =
        !q ||
        p.nombre.toLowerCase().includes(q) ||
        (p.codigo_barras || '').toLowerCase().includes(q) ||
        (p.categoria || '').toLowerCase().includes(q);
      const matchCat =
        categoriaFiltro === 'TODAS' || (p.categoria || '01 INSUMOS') === categoriaFiltro;

      if (!matchTexto || !matchCat) return false;

      if (soloConCambios) {
        const raw = conteos[p.id];
        if (raw === undefined || raw.trim() === '') return false;
        const num = parseFloat(raw);
        return !Number.isNaN(num) && Number(num.toFixed(4)) !== Number(p.stock_actual || 0);
      }

      return true;
    });
  }, [productos, busqueda, categoriaFiltro, soloConCambios, conteos]);

  const handleAplicarAjuste = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!esAdmin || aplicando) return;

    setAviso(null);

    if (lineasModificadas.length === 0) {
      setAviso({
        tipo: 'err',
        texto: 'Captura al menos un producto con diferencia respecto al stock en sistema.',
      });
      return;
    }

    if (!firmaBase64) {
      setAviso({
        tipo: 'err',
        texto: 'La firma digital del administrador es obligatoria para aplicar el ajuste.',
      });
      return;
    }

    setAplicando(true);
    iniciarCargaGlobal();

    try {
      const payloadLineas: InputLineaAjuste[] = lineasModificadas.map((l) => ({
        producto_id: l.producto.id,
        stock_contado: l.stockContado,
      }));

      const { data, error } = await inventarioService.registrarAjusteInventario({
        motivo,
        notas,
        firmaBase64,
        lineas: payloadLineas,
      });

      if (error) {
        setAviso({
          tipo: 'err',
          texto: `No se pudo aplicar el ajuste: ${error.message}`,
        });
        return;
      }

      const folioCreado =
        data && typeof data === 'object' && 'folio' in data ? String(data.folio) : 'registrado';

      setConteos({});
      setNotas('');
      setFirmaBase64('');
      setSoloConCambios(false);

      invalidarCache('productos', 'ajustes', 'movimientos_reporte', 'operaciones*');
      await cargarTodo(true);

      setAviso({
        tipo: 'ok',
        texto: `Ajuste ${folioCreado} aplicado correctamente. Se actualizaron ${lineasModificadas.length} productos y su trazabilidad.`,
      });
    } catch (err: unknown) {
      setAviso({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'Error inesperado al aplicar el ajuste.',
      });
    } finally {
      setAplicando(false);
      finalizarCargaGlobal();
    }
  };

  if (!cargando && !esAdmin) {
    return (
      <div className="min-h-screen bg-[#F2F2F2] p-6">
        <div className="max-w-lg mx-auto roal-card p-6 text-xs space-y-3">
          <div className="font-bold text-rose-600 text-sm">Acceso denegado</div>
          <p className="text-neutral-600">
            Solo los usuarios con rol <strong>Administrador</strong> pueden realizar o consultar ajustes de inventario.
          </p>
          <button
            type="button"
            onClick={() => router.push('/')}
            className="roal-btn-primary px-4 py-2 cursor-pointer"
          >
            Volver al inicio
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F2F2F2] text-[#0D0D0D] flex flex-col">
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Cabecera estilo SaaS con pestañas subrayadas */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-neutral-200 pb-3">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] mb-1">
              <button
                type="button"
                onClick={() => router.push('/')}
                className="text-[#BF8B2A] hover:text-[#0D0D0D] font-semibold"
              >
                ← Resumen de inventario
              </button>
              <span className="text-neutral-300">/</span>
              <span className="text-neutral-500">Ajuste de inventario</span>
            </div>
            <h1 className="text-xl font-bold text-[#0D0D0D] tracking-tight">
              Ajustes de Inventario
            </h1>
          </div>

          <div className="flex items-center gap-6 text-xs">
            <button
              type="button"
              onClick={() => setTab('nuevo')}
              className={`pb-2 font-semibold border-b-2 transition-colors ${
                tab === 'nuevo'
                  ? 'border-[#BF8B2A] text-[#0D0D0D]'
                  : 'border-transparent text-neutral-400 hover:text-neutral-700'
              }`}
            >
              Nuevo Ajuste de Inventario
            </button>
            <button
              type="button"
              onClick={() => setTab('historial')}
              className={`pb-2 font-semibold border-b-2 transition-colors ${
                tab === 'historial'
                  ? 'border-[#BF8B2A] text-[#0D0D0D]'
                  : 'border-transparent text-neutral-400 hover:text-neutral-700'
              }`}
            >
              Historial de Ajustes ({ajustes.length})
            </button>
          </div>
        </div>

        {aviso && (
          <div
            role="status"
            aria-live="polite"
            className={`p-3.5 rounded-2xl border text-xs flex items-center justify-between gap-2 ${
              aviso.tipo === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            <span>{aviso.texto}</span>
            {aviso.tipo === 'ok' && (
              <button
                type="button"
                onClick={() => setTab('historial')}
                className="text-[#0D0D0D] font-bold underline shrink-0"
              >
                Ver historial
              </button>
            )}
          </div>
        )}

        {/* === SUBVISTA 1: NUEVO AJUSTE DE INVENTARIO === */}
        {tab === 'nuevo' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
            {/* Tabla de conteo físico (2/3) */}
            <div className="lg:col-span-2 roal-card p-5 space-y-4">
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <input
                  type="search"
                  name="busqueda_ajuste"
                  aria-label="Buscar productos por código, nombre o categoría"
                  placeholder="Buscar por código, nombre o categoría…"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  className="flex-1 min-w-[200px] border border-neutral-200 bg-[#FEFEFE] rounded-xl px-3.5 py-2 focus-visible:outline-none focus-visible:border-[#BF8B2A] focus-visible:ring-2 focus-visible:ring-[#F2CA50]/30"
                />
                <select
                  aria-label="Filtrar ajuste por categoría"
                  value={categoriaFiltro}
                  onChange={(e) => setCategoriaFiltro(e.target.value)}
                  className="border border-neutral-200 rounded-xl px-3 py-2 bg-[#FEFEFE] focus-visible:outline-none focus-visible:border-[#BF8B2A]"
                >
                  <option value="TODAS">Todas las categorías</option>
                  {CATEGORIAS_ROBLES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
                <label className="inline-flex items-center gap-1.5 px-3 py-2 border border-neutral-200 rounded-xl bg-[#F2F2F2]/70 cursor-pointer select-none font-medium">
                  <input
                    type="checkbox"
                    checked={soloConCambios}
                    onChange={(e) => setSoloConCambios(e.target.checked)}
                    className="accent-[#BF8B2A]"
                  />
                  <span>Solo modificados ({lineasModificadas.length})</span>
                </label>
                {Object.keys(conteos).length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConteos({})}
                    className="text-neutral-500 hover:text-rose-600 underline px-1 font-medium"
                  >
                    Limpiar conteos
                  </button>
                )}
              </div>

              <div className="overflow-x-auto max-h-[65vh] overflow-y-auto border border-neutral-100 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[#FEFEFE] border-b border-neutral-200 text-neutral-500 font-semibold z-10">
                    <tr>
                      <th className="py-3 px-3">Código</th>
                      <th className="py-3 px-3">Producto</th>
                      <th className="py-3 px-3">Unidad</th>
                      <th className="py-3 px-3 text-right">Stock en sistema</th>
                      <th className="py-3 px-3 text-right w-36">Cantidad contada</th>
                      <th className="py-3 px-3 text-right">Diferencia</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {cargando && productos.length === 0 ? (
                      <SkeletonFilasTabla columnas={6} filas={8} />
                    ) : productosVisibles.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-neutral-400">
                          No hay productos que coincidan con los filtros actuales.
                        </td>
                      </tr>
                    ) : (
                      productosVisibles.map((p) => {
                        const stockSistema = Number(p.stock_actual || 0);
                        const valTexto = conteos[p.id] ?? '';
                        const parsed = valTexto.trim() !== '' ? parseFloat(valTexto) : NaN;
                        const tieneConteo = !Number.isNaN(parsed) && parsed >= 0;
                        const diff = tieneConteo ? Number((parsed - stockSistema).toFixed(4)) : 0;
                        const modificado = tieneConteo && diff !== 0;

                        return (
                          <tr
                            key={p.id}
                            className={`hover:bg-[#F2CA50]/10 transition-colors ${
                              modificado ? 'bg-[#F2CA50]/15' : ''
                            }`}
                          >
                            <td className="py-2.5 px-3 font-mono text-[11px] text-neutral-500">
                              {p.codigo_barras}
                            </td>
                            <td className="py-2.5 px-3 font-medium text-[#0D0D0D]">{p.nombre}</td>
                            <td className="py-2.5 px-3 text-neutral-500">{p.unidad_medida || 'Pza'}</td>
                            <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-neutral-700">
                              {stockSistema.toFixed(2)}
                            </td>
                            <td className="py-1.5 px-3 text-right">
                              <input
                                type="number"
                                inputMode="decimal"
                                step="any"
                                min="0"
                                aria-label={`Cantidad contada para ${p.nombre}`}
                                placeholder={stockSistema.toFixed(2)}
                                value={valTexto}
                                onFocus={(e) => e.target.select()}
                                onChange={(e) =>
                                  setConteos((prev) => ({
                                    ...prev,
                                    [p.id]: e.target.value,
                                  }))
                                }
                                className={`w-28 border rounded-xl px-2.5 py-1.5 text-right tabular-nums font-semibold focus-visible:outline-none focus-visible:border-[#BF8B2A] ${
                                  modificado
                                    ? 'border-[#BF8B2A] bg-[#F2CA50]/20 text-[#0D0D0D]'
                                    : 'border-neutral-200 bg-[#FEFEFE] text-[#0D0D0D]'
                                }`}
                              />
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums font-bold">
                              {!tieneConteo ? (
                                <span className="text-neutral-300 font-normal">—</span>
                              ) : diff > 0 ? (
                                <span className="text-emerald-600">+{diff.toFixed(2)}</span>
                              ) : diff < 0 ? (
                                <span className="text-rose-600">{diff.toFixed(2)}</span>
                              ) : (
                                <span className="text-neutral-400 font-normal">0.00</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Panel lateral de autorización y firma (1/3) */}
            <form
              onSubmit={handleAplicarAjuste}
              className="roal-card p-5 space-y-4 text-xs"
            >
              <div className="border-b border-neutral-100 pb-2.5 flex items-center justify-between">
                <h2 className="font-bold uppercase tracking-wide text-[#0D0D0D]">
                  Resumen del Ajuste
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-[#F2CA50]/30 text-[#0D0D0D] font-bold">
                  {lineasModificadas.length}{' '}
                  {lineasModificadas.length === 1 ? 'producto' : 'productos'}
                </span>
              </div>

              <div className="bg-[#F2F2F2]/70 rounded-xl p-3 space-y-1 text-[11px]">
                <div>
                  <span className="text-neutral-500">Administrador:</span>{' '}
                  <strong className="text-[#0D0D0D]">{perfil?.nombre || '—'}</strong>
                </div>
                <div>
                  <span className="text-neutral-500">Correo:</span>{' '}
                  <span className="text-neutral-700">{perfil?.email || '—'}</span>
                </div>
                <div>
                  <span className="text-neutral-500">Fecha y hora:</span>{' '}
                  <span className="text-neutral-700">{fechaHoraTexto || 'Sincronizando…'}</span>
                </div>
              </div>

              <div>
                <label htmlFor="ajuste-motivo" className="block font-semibold text-[#0D0D0D] mb-1.5">
                  Motivo *
                </label>
                <select
                  id="ajuste-motivo"
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  className="w-full border border-neutral-200 rounded-xl px-3 py-2 bg-[#FEFEFE] text-[#0D0D0D] focus-visible:outline-none focus-visible:border-[#BF8B2A]"
                >
                  {MOTIVOS_AJUSTE.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="ajuste-notas" className="block font-semibold text-[#0D0D0D] mb-1.5">
                  Observaciones
                </label>
                <textarea
                  id="ajuste-notas"
                  rows={3}
                  placeholder="Describe el detalle del conteo, merma o corrección…"
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  className="w-full border border-neutral-200 bg-[#FEFEFE] rounded-xl p-2.5 focus-visible:outline-none focus-visible:border-[#BF8B2A]"
                />
              </div>

              {lineasModificadas.length > 0 && (
                <div className="border border-neutral-200 rounded-xl max-h-36 overflow-y-auto divide-y divide-neutral-100">
                  {lineasModificadas.map((item) => (
                    <div
                      key={item.producto.id}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                    >
                      <span className="truncate text-neutral-700">{item.producto.nombre}</span>
                      <span
                        className={`font-bold shrink-0 tabular-nums ${
                          item.diferencia > 0 ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        {item.diferencia > 0
                          ? `+${item.diferencia.toFixed(2)}`
                          : item.diferencia.toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <PadFirmaAjuste
                firmaGuardada={firmaBase64}
                onGuardarFirma={setFirmaBase64}
                disabled={aplicando}
              />

              <button
                type="submit"
                disabled={aplicando || lineasModificadas.length === 0 || !firmaBase64}
                className="roal-btn-primary w-full py-2.5 cursor-pointer"
              >
                {aplicando ? 'Aplicando ajuste…' : 'Aplicar ajuste'}
              </button>
            </form>
          </div>
        )}

        {/* === SUBVISTA 2: HISTORIAL DE AJUSTES REALIZADOS === */}
        {tab === 'historial' && (
          <div className="roal-card overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-100 text-neutral-500 font-semibold">
                  <th className="py-3.5 px-4">Folio</th>
                  <th className="py-3.5 px-4">Fecha y hora</th>
                  <th className="py-3.5 px-4">Motivo</th>
                  <th className="py-3.5 px-4 text-right">Productos ajustados</th>
                  <th className="py-3.5 px-4">Responsable</th>
                  <th className="py-3.5 px-4 text-right">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {cargando && ajustes.length === 0 ? (
                  <SkeletonFilasTabla columnas={6} filas={8} />
                ) : ajustes.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-neutral-400">
                      Aún no se han registrado ajustes de inventario.
                    </td>
                  </tr>
                ) : (
                  ajustes.map((a) => {
                    const totalLineas = a.ajuste_inventario_lineas?.length ?? 0;
                    return (
                      <tr
                        key={a.id}
                        tabIndex={0}
                        onClick={() => setAjusteSeleccionado(a)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setAjusteSeleccionado(a);
                          }
                        }}
                        className="hover:bg-[#F2CA50]/10 cursor-pointer transition-colors"
                      >
                        <td className="py-3.5 px-4 font-bold text-[#0D0D0D]">{a.folio}</td>
                        <td className="py-3.5 px-4 text-neutral-600 whitespace-nowrap tabular-nums">
                          {new Date(a.created_at).toLocaleString('es-MX', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="px-2.5 py-0.5 rounded-full bg-[#F2CA50]/25 text-[#0D0D0D] font-semibold">
                            {a.motivo}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums font-bold text-[#0D0D0D]">
                          {totalLineas}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-[#0D0D0D]">{a.usuario_nombre}</div>
                          <div className="text-[11px] text-neutral-400">{a.usuario_email}</div>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setAjusteSeleccionado(a);
                            }}
                            className="text-[#BF8B2A] hover:text-[#0D0D0D] hover:underline font-semibold"
                          >
                            Ver detalle ›
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL DE DETALLE DEL AJUSTE CON FIRMA DIGITAL */}
      {ajusteSeleccionado && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Detalle del ajuste ${ajusteSeleccionado.folio}`}
          onClick={() => setAjusteSeleccionado(null)}
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 overscroll-contain"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#FEFEFE] border border-neutral-200 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden text-xs"
          >
            <div className="px-6 py-4 bg-[#F2F2F2]/60 border-b border-neutral-200 flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-[#0D0D0D]">{ajusteSeleccionado.folio}</h3>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#F2CA50]/25 text-[#0D0D0D] font-semibold">
                    {ajusteSeleccionado.motivo}
                  </span>
                </div>
                <p className="text-[11px] text-neutral-500 mt-0.5">
                  Responsable: <strong className="text-[#0D0D0D]">{ajusteSeleccionado.usuario_nombre}</strong> (
                  {ajusteSeleccionado.usuario_email}) •{' '}
                  {new Date(ajusteSeleccionado.created_at).toLocaleString('es-MX', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </p>
              </div>

              <button
                type="button"
                aria-label="Cerrar detalle del ajuste"
                onClick={() => setAjusteSeleccionado(null)}
                className="text-neutral-400 hover:text-[#0D0D0D] text-base font-bold px-2 py-1 transition-colors"
              >
                ✕
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 flex-1">
              {ajusteSeleccionado.notas && (
                <div className="bg-[#F2CA50]/20 border border-[#BF8B2A]/40 rounded-xl p-3 text-[#0D0D0D]">
                  <strong>Observaciones:</strong> {ajusteSeleccionado.notas}
                </div>
              )}

              <div className="border border-neutral-200 rounded-xl overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F2F2F2]/70 border-b border-neutral-200 text-neutral-600 font-semibold">
                    <tr>
                      <th className="py-2.5 px-3">Código</th>
                      <th className="py-2.5 px-3">Producto</th>
                      <th className="py-2.5 px-3 text-right">Stock anterior</th>
                      <th className="py-2.5 px-3 text-right">Stock nuevo</th>
                      <th className="py-2.5 px-3 text-right">Diferencia</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {(ajusteSeleccionado.ajuste_inventario_lineas || []).map((l) => {
                      const diff = Number(l.diferencia || 0);
                      return (
                        <tr key={l.id}>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-neutral-500">
                            {l.productos?.codigo_barras || '-'}
                          </td>
                          <td className="py-2.5 px-3 font-medium text-[#0D0D0D]">
                            {l.productos?.nombre || `Producto #${l.producto_id}`}{' '}
                            <span className="text-[11px] text-neutral-400">
                              ({l.productos?.unidad_medida || 'Pza'})
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-neutral-600">
                            {Number(l.stock_teorico).toFixed(2)}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#0D0D0D]">
                            {Number(l.stock_contado).toFixed(2)}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right tabular-nums font-bold ${
                              diff > 0 ? 'text-emerald-600' : 'text-rose-600'
                            }`}
                          >
                            {diff > 0 ? `+${diff.toFixed(2)}` : diff.toFixed(2)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="border border-neutral-200 rounded-xl p-3.5 bg-[#F2F2F2]/50 space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wide text-neutral-600">
                  Firma Digital Capturada
                </div>
                {ajusteSeleccionado.firma_base64 ? (
                  <Image
                    src={ajusteSeleccionado.firma_base64}
                    alt={`Firma de ${ajusteSeleccionado.usuario_nombre}`}
                    width={420}
                    height={130}
                    unoptimized
                    className="max-h-32 w-auto bg-[#FEFEFE] border border-neutral-200 rounded-xl p-2"
                  />
                ) : (
                  <p className="text-neutral-400">Sin imagen de firma registrada.</p>
                )}
              </div>
            </div>

            <div className="px-6 py-3.5 bg-[#F2F2F2]/60 border-t border-neutral-200 flex justify-end">
              <button
                type="button"
                onClick={() => setAjusteSeleccionado(null)}
                className="border border-neutral-200 bg-[#FEFEFE] hover:bg-neutral-100 text-[#0D0D0D] font-medium px-4 py-2 rounded-xl"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AjustesInventarioPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#f9fafb] text-[#374151]">
          <div className="bg-white border-b border-slate-200 px-4 py-2.5">
            <h1 className="text-sm font-semibold text-slate-800">Ajustes de Inventario</h1>
          </div>
          <div className="p-4 max-w-7xl mx-auto">
            <div className="bg-white border border-slate-200 rounded-xs overflow-x-auto shadow-2xs">
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-slate-100">
                  <SkeletonFilasTabla columnas={6} filas={8} />
                </tbody>
              </table>
            </div>
          </div>
        </div>
      }
    >
      <AjustesInventarioContenido />
    </Suspense>
  );
}
