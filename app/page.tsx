'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  finalizarCargaGlobal,
  guardarCache,
  iniciarCargaGlobal,
  invalidarCache,
  obtenerCache,
} from '../lib/cache';
import { supabase } from '../lib/supabase';
import { SkeletonFilasTabla } from '../components/SkeletonTabla';
import { inventarioService } from '../services/stockService';
import { Perfil, Producto, Transferencia } from '../types/stock';

interface BarraTemporal {
  etiqueta: string;
  cantidad: number;
  tipo: 'atrasada' | 'hoy' | 'futura';
  filtroUrl: string;
}

function analizarOperaciones(
  lista: Transferencia[],
  tipoMovimiento: 'ENTRADA' | 'SALIDA',
  fechaBaseHoy: Date | null
) {
  const pendientes = lista.filter((t) => t.estado === 'Borrador' || t.estado === 'Disponible');
  const enEspera = lista.filter((t) => t.estado === 'Borrador').length;

  if (!fechaBaseHoy) {
    return {
      pendientesCount: pendientes.length,
      conDemora: 0,
      enEspera,
      barras: [] as BarraTemporal[],
      maxCantidad: 1,
    };
  }

  const hoy = new Date(fechaBaseHoy);
  hoy.setHours(0, 0, 0, 0);

  const ayer = new Date(hoy);
  ayer.setDate(hoy.getDate() - 1);

  const manana = new Date(hoy);
  manana.setDate(hoy.getDate() + 1);

  let anteriores = 0;
  let deAyer = 0;
  let deHoy = 0;
  let deManana = 0;
  let futuras = 0;

  for (const t of pendientes) {
    if (!t.fecha_programada) {
      deHoy++;
      continue;
    }
    const fecha = new Date(t.fecha_programada);
    fecha.setHours(0, 0, 0, 0);

    if (fecha.getTime() < ayer.getTime()) {
      anteriores++;
    } else if (fecha.getTime() === ayer.getTime()) {
      deAyer++;
    } else if (fecha.getTime() === hoy.getTime()) {
      deHoy++;
    } else if (fecha.getTime() === manana.getTime()) {
      deManana++;
    } else {
      futuras++;
    }
  }

  const conDemora = anteriores + deAyer;
  const baseUrl = `/operaciones?tipo=${tipoMovimiento}`;
  const barras: BarraTemporal[] = [];

  if (anteriores > 0) {
    barras.push({
      etiqueta: 'Anteriores (Atrasadas)',
      cantidad: anteriores,
      tipo: 'atrasada',
      filtroUrl: `${baseUrl}&filtro=demora`,
    });
  }
  if (deAyer > 0) {
    barras.push({
      etiqueta: 'Ayer',
      cantidad: deAyer,
      tipo: 'atrasada',
      filtroUrl: `${baseUrl}&filtro=demora`,
    });
  }
  if (deHoy > 0) {
    barras.push({
      etiqueta: 'Hoy',
      cantidad: deHoy,
      tipo: 'hoy',
      filtroUrl: `${baseUrl}&filtro=hoy`,
    });
  }
  if (deManana > 0) {
    barras.push({
      etiqueta: 'Mañana',
      cantidad: deManana,
      tipo: 'futura',
      filtroUrl: `${baseUrl}&filtro=proximas`,
    });
  }
  if (futuras > 0) {
    barras.push({
      etiqueta: 'Próximas',
      cantidad: futuras,
      tipo: 'futura',
      filtroUrl: `${baseUrl}&filtro=proximas`,
    });
  }

  const maxCantidad = Math.max(1, ...barras.map((b) => b.cantidad));

  return {
    pendientesCount: pendientes.length,
    conDemora,
    enEspera,
    barras,
    maxCantidad,
  };
}

function TarjetaOperacion({
  titulo,
  subtitulo,
  tipo,
  textoBotonPendientes,
  transferencias,
  fechaHoy,
  onNueva,
}: {
  titulo: string;
  subtitulo: string;
  tipo: 'ENTRADA' | 'SALIDA';
  textoBotonPendientes: string;
  transferencias: Transferencia[];
  fechaHoy: Date | null;
  onNueva: (tipo: 'ENTRADA' | 'SALIDA') => void;
}) {
  const router = useRouter();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const stats = analizarOperaciones(transferencias, tipo, fechaHoy);

  const colorBarra = (tipoBarra: BarraTemporal['tipo']) => {
    if (tipoBarra === 'atrasada') return 'bg-rose-500 hover:bg-rose-600';
    if (tipoBarra === 'hoy') return 'bg-[#F2CA50] hover:bg-[#BF8B2A]';
    return 'bg-[#0D0D0D]/20 hover:bg-[#0D0D0D]/35';
  };

  const colorCuadritoTooltip = (tipoBarra: BarraTemporal['tipo']) => {
    if (tipoBarra === 'atrasada') return 'bg-rose-500';
    if (tipoBarra === 'hoy') return 'bg-[#F2CA50]';
    return 'bg-neutral-300';
  };

  return (
    <div className="roal-card p-5 flex flex-col justify-between min-h-[250px] relative">
      <div>
        <div className="flex justify-between items-start gap-3">
          <div>
            <button
              type="button"
              onClick={() => router.push(`/operaciones?tipo=${tipo}`)}
              className="text-[#0D0D0D] font-bold text-base hover:text-[#BF8B2A] transition-colors text-left"
            >
              {titulo}
            </button>
            <p className="text-[11px] text-neutral-500 mt-0.5">{subtitulo}</p>
          </div>
          <button
            type="button"
            onClick={() => onNueva(tipo)}
            className="text-xs bg-[#F2F2F2] hover:bg-[#F2CA50]/30 text-[#0D0D0D] font-semibold px-3 py-1.5 rounded-xl transition-colors"
            title="Crear nueva orden"
          >
            + Nueva
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={() =>
              router.push(
                stats.pendientesCount > 0
                  ? `/operaciones?tipo=${tipo}&filtro=pendientes`
                  : `/operaciones?tipo=${tipo}`
              )
            }
            className="roal-btn-primary text-xs px-4 py-2 cursor-pointer"
          >
            {stats.pendientesCount > 0
              ? `${stats.pendientesCount} ${textoBotonPendientes}`
              : 'Abrir listado'}
          </button>

          <div className="text-xs space-y-1.5 min-w-[140px]">
            {stats.conDemora > 0 && (
              <button
                type="button"
                onClick={() => router.push(`/operaciones?tipo=${tipo}&filtro=demora`)}
                className="w-full flex justify-between items-center text-rose-600 hover:underline font-semibold tabular-nums"
              >
                <span>Con demora</span>
                <span>{stats.conDemora}</span>
              </button>
            )}

            {stats.enEspera > 0 && (
              <button
                type="button"
                onClick={() => router.push(`/operaciones?tipo=${tipo}&filtro=espera`)}
                className="w-full flex justify-between items-center text-[#BF8B2A] hover:underline font-medium tabular-nums"
              >
                <span>En espera</span>
                <span>{stats.enEspera}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => router.push(`/operaciones?tipo=${tipo}`)}
              className="w-full flex justify-between items-center text-neutral-600 hover:text-[#0D0D0D] hover:underline tabular-nums"
            >
              <span>Total operaciones</span>
              <span className="font-bold text-[#0D0D0D]">{transferencias.length}</span>
            </button>
          </div>
        </div>
      </div>

      <div className="mt-6 h-24 flex items-end justify-around gap-4 px-3 pt-4 border-t border-neutral-100">
        {stats.barras.length === 0 ? (
          <div className="w-full flex items-end justify-between gap-3 h-14 px-2 opacity-40">
            {[25, 45, 20, 35].map((h, i) => (
              <div key={i} style={{ height: `${h}%` }} className="flex-1 bg-neutral-200 rounded-t-md" />
            ))}
          </div>
        ) : (
          stats.barras.map((barra, idx) => {
            const alturaPct = Math.max(25, Math.round((barra.cantidad / stats.maxCantidad) * 100));
            return (
              <div
                key={barra.etiqueta}
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
                onClick={() => router.push(barra.filtroUrl)}
                className="relative flex-1 max-w-[68px] h-full flex items-end justify-center cursor-pointer"
              >
                {hoverIdx === idx && (
                  <div className="absolute -top-12 left-1/2 -translate-x-1/2 bg-[#0D0D0D] text-[#FEFEFE] text-[11px] rounded-xl px-3 py-1.5 shadow-lg z-20 whitespace-nowrap pointer-events-none">
                    <div className="font-bold text-[#F2CA50]">{barra.etiqueta}</div>
                    <div className="flex items-center gap-1.5 mt-0.5 text-neutral-200 tabular-nums">
                      <span
                        className={`inline-block w-2.5 h-2.5 rounded-xs ${colorCuadritoTooltip(
                          barra.tipo
                        )}`}
                      />
                      <span>Traslados: {barra.cantidad}</span>
                    </div>
                  </div>
                )}

                <div
                  style={{ height: `${alturaPct}%` }}
                  className={`w-full rounded-t-lg transition-colors ${colorBarra(barra.tipo)}`}
                />
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function ResumenInventarioContenido() {
  const router = useRouter();
  const perfilCache = obtenerCache<Perfil>('perfil_actual');
  const esStaffCache = perfilCache?.rol === 'admin' || perfilCache?.rol === 'almacenista';

  const [perfil, setPerfil] = useState<Perfil | null>(() => perfilCache);
  const [transferencias, setTransferencias] = useState<Transferencia[]>(() =>
    esStaffCache ? obtenerCache<Transferencia[]>('operaciones_TODAS') || [] : []
  );
  const [misPedidos, setMisPedidos] = useState<Transferencia[]>(() =>
    !esStaffCache ? obtenerCache<Transferencia[]>('pedidos_recientes') || [] : []
  );
  const [productos, setProductos] = useState<Producto[]>(() =>
    esStaffCache ? obtenerCache<Producto[]>('productos') || [] : []
  );
  const [cargando, setCargando] = useState(() => !perfilCache);
  const [userEmail, setUserEmail] = useState<string>('');
  const [fechaHoy, setFechaHoy] = useState<Date | null>(null);
  const [fechaTexto, setFechaTexto] = useState<string>('');

  useEffect(() => {
    let cancelado = false;
    const initTimer = setTimeout(() => {
      if (cancelado) return;
      const ahora = new Date();
      setFechaHoy(ahora);
      setFechaTexto(
        ahora.toLocaleDateString('es-MX', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })
      );
    }, 0);

    const cargarDashboard = async () => {
      iniciarCargaGlobal();
      try {
        const { user, perfil: p } = await inventarioService.obtenerSesionYPerfil();
        if (cancelado) return;

        if (!user || !p) {
          invalidarCache('perfil_actual', 'operaciones*', 'productos', 'pedidos_recientes*');
          setPerfil(null);
          router.replace('/login');
          return;
        }

        setPerfil(p);
        setUserEmail(p.email || user.email || '');
        guardarCache('perfil_actual', p);

        if (p?.rol === 'admin' || p?.rol === 'almacenista') {
          const [listaTransf, listaProds] = await Promise.all([
            inventarioService.listarTransferencias(),
            inventarioService.listarProductos(),
          ]);
          if (cancelado) return;
          setTransferencias(listaTransf);
          setProductos(listaProds);
          guardarCache('operaciones_TODAS', listaTransf);
          guardarCache('productos', listaProds);
        } else if (p?.id) {
          // Clientes externos / Estación 33: solo sus propios pedidos, nunca datos internos de almacén
          const { data: propios } = await supabase
            .from('transferencias')
            .select('*')
            .eq('tipo', 'SALIDA')
            .eq('usuario_id', p.id)
            .order('id', { ascending: false })
            .limit(30);
          if (cancelado) return;
          const listaPropia = (propios as Transferencia[]) || [];
          setMisPedidos(listaPropia);
          guardarCache('pedidos_recientes', listaPropia);
        }
      } finally {
        if (!cancelado) setCargando(false);
        finalizarCargaGlobal();
      }
    };

    void cargarDashboard();
    return () => {
      cancelado = true;
      clearTimeout(initTimer);
    };
  }, [router]);

  const esStaff = perfil?.rol === 'admin' || perfil?.rol === 'almacenista';

  const recepciones = useMemo(
    () => transferencias.filter((t) => t.tipo === 'ENTRADA'),
    [transferencias]
  );
  const entregas = useMemo(
    () => transferencias.filter((t) => t.tipo === 'SALIDA'),
    [transferencias]
  );

  const kpis = useMemo(() => {
    const recPend = recepciones.filter((t) => t.estado === 'Borrador' || t.estado === 'Disponible').length;
    const entPend = entregas.filter((t) => t.estado === 'Borrador' || t.estado === 'Disponible').length;
    const bajoStock = productos.filter(
      (p) => Number(p.stock_actual || 0) <= Number(p.stock_minimo || 0)
    ).length;
    const hechas = transferencias.filter((t) => t.estado === 'Hecho').length;
    const disponibles = transferencias.filter((t) => t.estado === 'Disponible').length;
    const borradores = transferencias.filter((t) => t.estado === 'Borrador').length;
    const canceladas = transferencias.filter((t) => t.estado === 'Cancelado').length;

    return {
      recPend,
      entPend,
      bajoStock,
      hechas,
      disponibles,
      borradores,
      canceladas,
      totalTransf: transferencias.length,
    };
  }, [recepciones, entregas, productos, transferencias]);

  const handleNueva = async (tipo: 'ENTRADA' | 'SALIDA') => {
    if (!esStaff) return;
    const email = perfil?.email || userEmail;
    if (!email) return;
    iniciarCargaGlobal();
    try {
      const { data } = await inventarioService.crearTransferencia(
        tipo,
        email,
        perfil?.nombre || email
      );
      invalidarCache('operaciones*', 'pedidos_recientes', 'movimientos_reporte');
      if (data) router.push(`/operaciones/${data.id}`);
    } finally {
      finalizarCargaGlobal();
    }
  };

  // Estado mientras se verifica el rol o si no hay perfil autenticado (sin exponer datos internos)
  if ((cargando && !perfil) || !perfil) {
    return (
      <div className="min-h-screen bg-[#F2F2F2] text-[#0D0D0D]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
          <div className="h-12 w-64 bg-neutral-200/70 rounded-xl animate-pulse" />
          <div className="roal-card p-5">
            <table className="w-full text-left text-xs">
              <tbody className="divide-y divide-neutral-100">
                <SkeletonFilasTabla columnas={4} filas={6} />
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VISTA EXCLUSIVA PARA CLIENTES (estacion33 / comprador): SOLO SUS PEDIDOS
  // =========================================================================
  if (perfil && !esStaff) {
    const enPreparacion = misPedidos.filter((p) => p.estado === 'Disponible' || p.estado === 'Borrador').length;
    const entregados = misPedidos.filter((p) => p.estado === 'Hecho').length;

    return (
      <div className="min-h-screen bg-[#F2F2F2] text-[#0D0D0D]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-[#0D0D0D] tracking-tight">
                Bienvenido, {perfil.nombre}
              </h1>
              <p className="text-xs text-neutral-500 mt-0.5 capitalize">
                {fechaTexto || 'Resumen personal de tus pedidos'} •{' '}
                {perfil.rol === 'estacion33'
                  ? 'Tarifa Preferencial Estación 33'
                  : 'Tarifa Cliente'}
              </p>
            </div>

            <button
              type="button"
              onClick={() => router.push('/pedidos')}
              className="roal-btn-primary text-xs px-5 py-2.5 cursor-pointer"
            >
              + Levantar nuevo pedido
            </button>
          </div>

          {/* 3 KPIs estrictamente personales */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="roal-card p-5 flex items-center justify-between">
              <div>
                <div className="text-2xl font-extrabold text-[#0D0D0D] tabular-nums">
                  {enPreparacion}
                </div>
                <div className="text-xs text-neutral-500 mt-0.5">Pedidos en preparación</div>
              </div>
              <div className="w-11 h-11 rounded-full bg-[#F2CA50]/25 text-[#BF8B2A] flex items-center justify-center">
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
            </div>

            <div className="roal-card p-5 flex items-center justify-between">
              <div>
                <div className="text-2xl font-extrabold text-[#0D0D0D] tabular-nums">
                  {entregados}
                </div>
                <div className="text-xs text-neutral-500 mt-0.5">Pedidos entregados</div>
              </div>
              <div className="w-11 h-11 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M5 13l4 4L19 7" />
                </svg>
              </div>
            </div>

            <div className="roal-card p-5 flex items-center justify-between">
              <div>
                <div className="text-2xl font-extrabold text-[#0D0D0D] tabular-nums">
                  {misPedidos.length}
                </div>
                <div className="text-xs text-neutral-500 mt-0.5">Total de mis pedidos</div>
              </div>
              <div className="w-11 h-11 rounded-full bg-[#0D0D0D]/8 text-[#0D0D0D] flex items-center justify-center">
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                </svg>
              </div>
            </div>
          </div>

          {/* Tabla exclusivamente de los pedidos del usuario */}
          <div className="roal-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0D0D0D]">Mis pedidos recientes</h2>
              <button
                type="button"
                onClick={() => router.push('/pedidos')}
                className="text-xs font-semibold text-[#BF8B2A] hover:text-[#0D0D0D] hover:underline"
              >
                Ir a Levantar Pedido →
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-neutral-100 text-neutral-500 font-semibold">
                    <th className="py-2.5 px-3">Folio</th>
                    <th className="py-2.5 px-3">Fecha solicitada</th>
                    <th className="py-2.5 px-3">Nota</th>
                    <th className="py-2.5 px-3 text-right">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {cargando && misPedidos.length === 0 ? (
                    <SkeletonFilasTabla columnas={4} filas={5} />
                  ) : misPedidos.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-neutral-400">
                        Aún no has levantado pedidos. Haz clic en <strong>+ Levantar nuevo pedido</strong>.
                      </td>
                    </tr>
                  ) : (
                    misPedidos.map((ped) => (
                      <tr
                        key={ped.id}
                        tabIndex={0}
                        onClick={() => router.push('/pedidos')}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            router.push('/pedidos');
                          }
                        }}
                        className="hover:bg-[#F2CA50]/10 cursor-pointer transition-colors"
                      >
                        <td className="py-3 px-3 font-bold text-[#0D0D0D]">{ped.folio}</td>
                        <td className="py-3 px-3 tabular-nums text-neutral-600">
                          {ped.fecha_programada
                            ? new Date(ped.fecha_programada).toLocaleDateString('es-MX')
                            : '—'}
                        </td>
                        <td className="py-3 px-3 text-neutral-500 truncate max-w-[240px]">
                          {ped.nota || '—'}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <span
                            className={`text-[11px] font-semibold ${
                              ped.estado === 'Hecho'
                                ? 'text-emerald-600'
                                : ped.estado === 'Cancelado'
                                ? 'text-rose-500'
                                : 'text-[#BF8B2A]'
                            }`}
                          >
                            {ped.estado === 'Hecho'
                              ? 'Entregado'
                              : ped.estado === 'Disponible'
                              ? 'En preparación'
                              : ped.estado}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VISTA DE ALMACÉN / ADMINISTRACIÓN (admin y almacenista)
  // =========================================================================
  const totalDonut = Math.max(1, kpis.hechas + kpis.disponibles + kpis.borradores);
  const pctHechas = (kpis.hechas / totalDonut) * 100;
  const pctDisp = (kpis.disponibles / totalDonut) * 100;
  const pctBorr = (kpis.borradores / totalDonut) * 100;

  return (
    <div className="min-h-screen bg-[#F2F2F2] text-[#0D0D0D]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-[#0D0D0D] tracking-tight">
              Bienvenido, {perfil?.nombre || 'Equipo ROAL'}
            </h1>
            <p className="text-xs text-neutral-500 mt-0.5 capitalize">
              {fechaTexto || 'Resumen general de almacén e inventario'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <button
              type="button"
              onClick={() => handleNueva('ENTRADA')}
              className="bg-[#FEFEFE] border border-neutral-200 hover:border-[#BF8B2A] text-[#0D0D0D] font-semibold px-4 py-2 rounded-xl transition-colors"
            >
              + Nueva recepción
            </button>
            <button
              type="button"
              onClick={() => handleNueva('SALIDA')}
              className="roal-btn-primary px-4 py-2 cursor-pointer"
            >
              + Nueva entrega
            </button>
          </div>
        </div>

        {/* 4 Tarjetas KPI superiores */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={() => router.push('/operaciones?tipo=ENTRADA&filtro=pendientes')}
            className="roal-card p-5 text-left flex items-center justify-between gap-3 hover:border-[#BF8B2A]/40 transition-colors cursor-pointer"
          >
            <div>
              <div className="text-2xl font-extrabold text-[#0D0D0D] tabular-nums">
                {kpis.recPend}
              </div>
              <div className="text-xs font-medium text-neutral-500 mt-0.5">
                Recepciones pendientes
              </div>
              <div className="text-[11px] text-[#BF8B2A] font-semibold mt-2">
                {recepciones.length} totales registradas
              </div>
            </div>
            <div className="w-11 h-11 rounded-full bg-[#F2CA50]/25 text-[#BF8B2A] flex items-center justify-center shrink-0">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
              </svg>
            </div>
          </button>

          <button
            type="button"
            onClick={() => router.push('/operaciones?tipo=SALIDA&filtro=pendientes')}
            className="roal-card p-5 text-left flex items-center justify-between gap-3 hover:border-[#BF8B2A]/40 transition-colors cursor-pointer"
          >
            <div>
              <div className="text-2xl font-extrabold text-[#0D0D0D] tabular-nums">
                {kpis.entPend}
              </div>
              <div className="text-xs font-medium text-neutral-500 mt-0.5">
                Órdenes por entregar
              </div>
              <div className="text-[11px] text-neutral-500 mt-2">
                {entregas.length} salidas registradas
              </div>
            </div>
            <div className="w-11 h-11 rounded-full bg-[#0D0D0D]/8 text-[#0D0D0D] flex items-center justify-center shrink-0">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M5 12h14m-4-4l4 4-4 4" />
              </svg>
            </div>
          </button>

          <button
            type="button"
            onClick={() => router.push('/productos')}
            className="roal-card p-5 text-left flex items-center justify-between gap-3 hover:border-[#BF8B2A]/40 transition-colors cursor-pointer"
          >
            <div>
              <div className="text-2xl font-extrabold text-[#0D0D0D] tabular-nums">
                {kpis.bajoStock}
              </div>
              <div className="text-xs font-medium text-neutral-500 mt-0.5">
                Productos en stock bajo
              </div>
              <div className="text-[11px] text-rose-600 font-semibold mt-2">
                De {productos.length} en catálogo
              </div>
            </div>
            <div className="w-11 h-11 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
              </svg>
            </div>
          </button>

          <button
            type="button"
            onClick={() => router.push('/reportes')}
            className="roal-card p-5 text-left flex items-center justify-between gap-3 hover:border-[#BF8B2A]/40 transition-colors cursor-pointer"
          >
            <div>
              <div className="text-2xl font-extrabold text-[#0D0D0D] tabular-nums">
                {kpis.hechas}
              </div>
              <div className="text-xs font-medium text-neutral-500 mt-0.5">
                Operaciones validadas
              </div>
              <div className="text-[11px] text-emerald-600 font-semibold mt-2">
                Ver análisis y gráficas →
              </div>
            </div>
            <div className="w-11 h-11 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M5 13l4 4L19 7" />
              </svg>
            </div>
          </button>
        </div>

        {/* Tarjetas operativas con barras temporales */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <TarjetaOperacion
            titulo="Recepciones"
            subtitulo="Entradas de mercancía y compras a proveedores"
            tipo="ENTRADA"
            textoBotonPendientes="Por recibir"
            transferencias={recepciones}
            fechaHoy={fechaHoy}
            onNueva={handleNueva}
          />

          <TarjetaOperacion
            titulo="Órdenes de entrega"
            subtitulo="Pedidos de sucursales, clientes externos y despachos"
            tipo="SALIDA"
            textoBotonPendientes="Por entregar"
            transferencias={entregas}
            fechaHoy={fechaHoy}
            onNueva={handleNueva}
          />
        </div>

        {/* Fila inferior: Actividad reciente + Gráfica Donut resumen */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 roal-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0D0D0D]">Movimientos recientes</h2>
              <button
                type="button"
                onClick={() => router.push('/operaciones')}
                className="text-xs font-semibold text-[#BF8B2A] hover:text-[#0D0D0D] hover:underline"
              >
                Ver todos
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-neutral-100 text-neutral-500 font-semibold">
                    <th className="py-2.5 px-3">Folio</th>
                    <th className="py-2.5 px-3">Tipo</th>
                    <th className="py-2.5 px-3">Contacto</th>
                    <th className="py-2.5 px-3 text-right">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {cargando && transferencias.length === 0 ? (
                    <SkeletonFilasTabla columnas={4} filas={5} />
                  ) : transferencias.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-neutral-400">
                        Sin operaciones registradas aún.
                      </td>
                    </tr>
                  ) : (
                    transferencias.slice(0, 6).map((t) => (
                      <tr
                        key={t.id}
                        tabIndex={0}
                        onClick={() => router.push(`/operaciones/${t.id}`)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            router.push(`/operaciones/${t.id}`);
                          }
                        }}
                        className="hover:bg-[#F2F2F2]/60 cursor-pointer transition-colors"
                      >
                        <td className="py-3 px-3 font-semibold text-[#0D0D0D]">{t.folio}</td>
                        <td className="py-3 px-3 text-neutral-600">
                          {t.tipo === 'ENTRADA' ? 'Recepción' : 'Entrega'}
                        </td>
                        <td className="py-3 px-3 text-neutral-700 truncate max-w-[180px]">
                          {t.contacto || 'Sin contacto'}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <span
                            className={`text-[11px] font-semibold ${
                              t.estado === 'Hecho'
                                ? 'text-emerald-600'
                                : t.estado === 'Disponible'
                                ? 'text-[#BF8B2A]'
                                : t.estado === 'Cancelado'
                                ? 'text-rose-500'
                                : 'text-neutral-500'
                            }`}
                          >
                            {t.estado}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="roal-card p-5 flex flex-col justify-between space-y-4">
            <div>
              <h2 className="text-sm font-bold text-[#0D0D0D]">Estado de operaciones</h2>
              <p className="text-[11px] text-neutral-500 mt-0.5 tabular-nums">
                {kpis.totalTransf} órdenes totales en sistema
              </p>
            </div>

            <div className="flex items-center justify-between gap-4 py-2">
              <div className="space-y-3 text-xs">
                <div className="flex items-center gap-2">
                  <span className="w-1.5 h-5 rounded-full bg-[#BF8B2A]" />
                  <div>
                    <div className="font-bold text-[#0D0D0D] tabular-nums">{kpis.disponibles}</div>
                    <div className="text-[11px] text-neutral-500">Por realizar</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-1.5 h-5 rounded-full bg-emerald-600" />
                  <div>
                    <div className="font-bold text-[#0D0D0D] tabular-nums">{kpis.hechas}</div>
                    <div className="text-[11px] text-neutral-500">Validadas</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-1.5 h-5 rounded-full bg-[#0D0D0D]" />
                  <div>
                    <div className="font-bold text-[#0D0D0D] tabular-nums">{kpis.borradores}</div>
                    <div className="text-[11px] text-neutral-500">Borrador</div>
                  </div>
                </div>
              </div>

              <svg viewBox="0 0 120 120" className="w-32 h-32 shrink-0 -rotate-90" aria-hidden="true">
                <circle cx="60" cy="60" r="42" fill="none" stroke="#F2F2F2" strokeWidth="18" />
                <circle
                  cx="60"
                  cy="60"
                  r="42"
                  fill="none"
                  stroke="#16a34a"
                  strokeWidth="18"
                  strokeDasharray={`${(pctHechas / 100) * 263.9} 263.9`}
                  strokeDashoffset="0"
                />
                <circle
                  cx="60"
                  cy="60"
                  r="42"
                  fill="none"
                  stroke="#F2CA50"
                  strokeWidth="18"
                  strokeDasharray={`${(pctDisp / 100) * 263.9} 263.9`}
                  strokeDashoffset={`${-((pctHechas / 100) * 263.9)}`}
                />
                <circle
                  cx="60"
                  cy="60"
                  r="42"
                  fill="none"
                  stroke="#0D0D0D"
                  strokeWidth="18"
                  strokeDasharray={`${(pctBorr / 100) * 263.9} 263.9`}
                  strokeDashoffset={`${-(((pctHechas + pctDisp) / 100) * 263.9)}`}
                />
              </svg>
            </div>

            <div className="text-[11px] text-neutral-400 border-t border-neutral-100 pt-2.5 flex justify-between">
              <span>Canceladas</span>
              <span className="font-semibold text-neutral-600 tabular-nums">{kpis.canceladas}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ResumenInventarioPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F2F2F2] p-6">
          <div className="max-w-7xl mx-auto roal-card p-5">
            <table className="w-full text-left text-xs">
              <tbody className="divide-y divide-neutral-100">
                <SkeletonFilasTabla columnas={4} filas={6} />
              </tbody>
            </table>
          </div>
        </div>
      }
    >
      <ResumenInventarioContenido />
    </Suspense>
  );
}
