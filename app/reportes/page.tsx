'use client';

import { Fragment, Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '../../lib/supabase';
import {
  finalizarCargaGlobal,
  guardarCache,
  iniciarCargaGlobal,
  obtenerCache,
} from '../../lib/cache';
import { SkeletonFilasTabla, SkeletonListaCompacta } from '../../components/SkeletonTabla';
import { inventarioService } from '../../services/stockService';
import { Perfil } from '../../types/stock';

type VistaReporte = 'pivot' | 'grafico';
type TipoGrafico = 'barras' | 'pastel';
type CampoAgrupacion =
  | 'producto'
  | 'tipo_operacion'
  | 'recoleccion'
  | 'estado'
  | 'fecha_creacion'
  | 'fecha'
  | 'categoria'
  | 'contacto';

type MedidaActiva = 'cantidad' | 'numero' | 'importe';

interface MovimientoPlano {
  id: number;
  transferencia_id: number;
  folio: string;
  recoleccion: string;
  tipo: 'ENTRADA' | 'SALIDA';
  tipo_operacion: string;
  contacto: string;
  estado_raw: 'Borrador' | 'Disponible' | 'Hecho' | 'Cancelado';
  estado: string;
  fecha_programada: string;
  created_at: string;
  fecha: string;
  fecha_creacion: string;
  codigo_barras: string;
  producto: string;
  categoria: string;
  unidad_medida: string;
  cantidad_efectiva: number;
  importe: number;
}

const ETIQUETAS_AGRUPACION: Record<CampoAgrupacion, string> = {
  producto: 'Producto',
  tipo_operacion: 'Tipo de operación',
  recoleccion: 'Recolección (Orden)',
  estado: 'Estado',
  fecha_creacion: 'Fecha de creación',
  fecha: 'Fecha',
  categoria: 'Categoría de producto',
  contacto: 'Cliente / Proveedor',
};

const ORDEN_ESTADOS = ['Listo', 'Por hacer', 'Hecho', 'Desechado'];

// Paleta estilo Odoo para gráfica de pastel
const PALETA_PASTEL_ODOO = [
  '#6cb4ee',
  '#3b82f6',
  '#2563eb',
  '#1d4ed8',
  '#a855f7',
  '#7e22ce',
  '#581c87',
  '#f43f5e',
  '#e11d48',
  '#9f1239',
  '#2dd4bf',
  '#0d9488',
  '#115e59',
  '#fb923c',
  '#ea580c',
  '#c2410c',
  '#9a3412',
  '#6366f1',
  '#4338ca',
  '#312e81',
];

function traducirEstadoOdoo(estado: string): string {
  switch (estado) {
    case 'Disponible':
      return 'Listo';
    case 'Borrador':
      return 'Por hacer';
    case 'Hecho':
      return 'Hecho';
    case 'Cancelado':
      return 'Desechado';
    default:
      return estado;
  }
}

function formatearMes(fechaIso?: string): string {
  if (!fechaIso) return 'Sin fecha';
  const d = new Date(fechaIso);
  if (Number.isNaN(d.getTime())) return 'Sin fecha';
  const texto = d.toLocaleDateString('es-MX', { year: 'numeric', month: 'long' });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

function AnalisisMovimientosContenido() {
  const router = useRouter();
  const [perfil, setPerfil] = useState<Perfil | null>(() => obtenerCache<Perfil>('perfil_actual'));
  const [movimientos, setMovimientos] = useState<MovimientoPlano[]>(
    () => obtenerCache<MovimientoPlano[]>('movimientos_reporte') || []
  );
  const [cargando, setCargando] = useState(
    () => !obtenerCache<MovimientoPlano[]>('movimientos_reporte')
  );
  const [fechaReferencia, setFechaReferencia] = useState<Date | null>(null);

  // Solo 2 vistas: Tabla dinámica y Gráfica (Barras o Pastel)
  const [vista, setVista] = useState<VistaReporte>('pivot');
  const [tipoGrafico, setTipoGrafico] = useState<TipoGrafico>('barras');

  // Estados de hover para tooltips interactivos en Barras y Pastel
  const [barraHover, setBarraHover] = useState<number | null>(null);
  const [rebanadaHover, setRebanadaHover] = useState<number | null>(null);

  // Buscador y menús desplegables
  const [busqueda, setBusqueda] = useState('');
  const [menuBusquedaAbierto, setMenuBusquedaAbierto] = useState(false);
  const [menuMedidasAbierto, setMenuMedidasAbierto] = useState(false);
  const [subMenuFechaAbierto, setSubMenuFechaAbierto] = useState(false);
  const [subMenuPersonalizadoAbierto, setSubMenuPersonalizadoAbierto] = useState(false);

  // Filtros activos
  const [filtrosActivos, setFiltrosActivos] = useState<string[]>([]);
  const [filtroFecha, setFiltroFecha] = useState<'TODOS' | 'HOY' | 'SEMANA' | 'MES'>('TODOS');

  // Agrupaciones de Tabla Dinámica y Gráfica
  const [agruparFila, setAgruparFila] = useState<CampoAgrupacion>('producto');
  const [agruparColumna, setAgruparColumna] = useState<CampoAgrupacion>('tipo_operacion');
  const [filasExpandidas, setFilasExpandidas] = useState<Record<string, boolean>>({});
  const [medidas, setMedidas] = useState<MedidaActiva[]>(['cantidad', 'numero']);

  const esAdmin = perfil?.rol === 'admin';

  useEffect(() => {
    setFechaReferencia(new Date());
  }, []);

  useEffect(() => {
    const cargarMovimientos = async () => {
      iniciarCargaGlobal();
      try {
        const [{ perfil: p }, { data, error }] = await Promise.all([
          inventarioService.obtenerSesionYPerfil(),
          supabase
            .from('transferencia_lineas')
            .select(
              `
              id,
              transferencia_id,
              producto_id,
              demanda,
              cantidad_real,
              costo_unitario,
              precio_unitario,
              productos (
                nombre,
                codigo_barras,
                categoria,
                unidad_medida,
                costo,
                precio_est33,
                precio_otros
              ),
              transferencias!inner (
                id,
                folio,
                tipo,
                tipo_cliente,
                contacto,
                estado,
                fecha_programada,
                created_at
              )
            `
            )
            .order('id', { ascending: false }),
        ]);

        setPerfil(p);
        if (p) guardarCache('perfil_actual', p);

        if (!error && data) {
          const planos: MovimientoPlano[] = (data as unknown as any[]).map((row) => {
            const tr = row.transferencias;
            const pr = row.productos || {};
            const esEntrada = tr.tipo === 'ENTRADA';

            const demanda = Number(row.demanda || 0);
            const cantReal =
              row.cantidad_real !== null && row.cantidad_real !== undefined
                ? Number(row.cantidad_real)
                : demanda;

            const cantidadEfectiva =
              tr.estado === 'Cancelado' ? 0 : tr.estado === 'Hecho' ? cantReal : demanda;

            const costoUnit =
              Number(row.costo_unitario || 0) > 0
                ? Number(row.costo_unitario)
                : Number(pr.costo || 0);

            const precioFallback =
              tr.tipo_cliente === 'EXTERNO'
                ? Number(pr.precio_otros || 0)
                : Number(pr.precio_est33 || 0);

            const precioUnit =
              Number(row.precio_unitario || 0) > 0
                ? Number(row.precio_unitario)
                : precioFallback;

            const importe = cantidadEfectiva * (esEntrada ? costoUnit : precioUnit);
            const contactoLimpio = tr.contacto?.trim() || 'Sin contacto';

            return {
              id: row.id,
              transferencia_id: tr.id,
              folio: tr.folio,
              recoleccion: `${tr.folio} (${contactoLimpio})`,
              tipo: tr.tipo,
              tipo_operacion: esEntrada ? 'Recepciones (Entrante)' : 'Órdenes de entrega (Saliente)',
              contacto: contactoLimpio,
              estado_raw: tr.estado,
              estado: traducirEstadoOdoo(tr.estado),
              fecha_programada: tr.fecha_programada,
              created_at: tr.created_at || tr.fecha_programada,
              fecha: formatearMes(tr.fecha_programada),
              fecha_creacion: formatearMes(tr.created_at || tr.fecha_programada),
              codigo_barras: pr.codigo_barras || 'S/C',
              producto: `[${pr.codigo_barras || 'S/C'}] ${pr.nombre || 'Producto'}`,
              categoria: pr.categoria || '01 INSUMOS',
              unidad_medida: pr.unidad_medida || 'pza',
              cantidad_efectiva: cantidadEfectiva,
              importe,
            };
          });

          setMovimientos(planos);
          guardarCache('movimientos_reporte', planos);
        }
      } finally {
        setCargando(false);
        finalizarCargaGlobal();
      }
    };

    cargarMovimientos();
  }, []);

  const toggleFiltro = (clave: string) => {
    setFiltrosActivos((prev) =>
      prev.includes(clave) ? prev.filter((f) => f !== clave) : [...prev, clave]
    );
  };

  const toggleMedida = (m: MedidaActiva) => {
    setMedidas((prev) => {
      if (prev.includes(m)) {
        return prev.length > 1 ? prev.filter((item) => item !== m) : prev;
      }
      return [...prev, m];
    });
  };

  // Filtrado combinado
  const movimientosFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();

    const filtrosEstado = filtrosActivos.filter((f) =>
      ['Listo', 'Por hacer', 'Hecho', 'Desechado'].includes(f)
    );
    const filtrosTipo = filtrosActivos.filter((f) =>
      ['Entrante', 'Saliente', 'Inventario'].includes(f)
    );

    return movimientos.filter((m) => {
      if (q) {
        const coincide =
          m.producto.toLowerCase().includes(q) ||
          m.folio.toLowerCase().includes(q) ||
          m.contacto.toLowerCase().includes(q) ||
          m.categoria.toLowerCase().includes(q);
        if (!coincide) return false;
      }

      if (filtrosEstado.length > 0 && !filtrosEstado.includes(m.estado)) {
        return false;
      }

      if (filtrosTipo.length > 0) {
        const cumpleTipo = filtrosTipo.some((ft) => {
          if (ft === 'Entrante') return m.tipo === 'ENTRADA';
          if (ft === 'Saliente') return m.tipo === 'SALIDA';
          if (ft === 'Inventario') return m.folio.startsWith('WH/INV');
          return false;
        });
        if (!cumpleTipo) return false;
      }

      if (filtroFecha !== 'TODOS' && fechaReferencia) {
        const f = new Date(m.fecha_programada);
        if (filtroFecha === 'HOY') {
          if (f.toDateString() !== fechaReferencia.toDateString()) return false;
        } else if (filtroFecha === 'SEMANA') {
          const hace7 = new Date(fechaReferencia);
          hace7.setDate(fechaReferencia.getDate() - 7);
          if (f < hace7) return false;
        } else if (filtroFecha === 'MES') {
          if (
            f.getMonth() !== fechaReferencia.getMonth() ||
            f.getFullYear() !== fechaReferencia.getFullYear()
          ) {
            return false;
          }
        }
      }

      return true;
    });
  }, [movimientos, busqueda, filtrosActivos, filtroFecha, fechaReferencia]);

  // Construcción de la matriz para Tabla Dinámica (Pivot)
  const datosPivot = useMemo(() => {
    const columnasSet = new Set<string>();
    const filasSet = new Set<string>();

    movimientosFiltrados.forEach((m) => {
      filasSet.add(String(m[agruparFila]));
      columnasSet.add(String(m[agruparColumna]));
    });

    const ordenarClaves = (claves: string[], campo: CampoAgrupacion) => {
      if (campo === 'estado') {
        return claves.sort((a, b) => {
          const ia = ORDEN_ESTADOS.indexOf(a);
          const ib = ORDEN_ESTADOS.indexOf(b);
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        });
      }
      return claves.sort((a, b) => a.localeCompare(b));
    };

    const filas = ordenarClaves(Array.from(filasSet), agruparFila);
    const columnas = ordenarClaves(Array.from(columnasSet), agruparColumna);

    type CeldaMetricas = {
      cantidad: number;
      transferenciasIds: Set<number>;
      importe: number;
      lineas: MovimientoPlano[];
    };

    const crearCelda = (): CeldaMetricas => ({
      cantidad: 0,
      transferenciasIds: new Set<number>(),
      importe: 0,
      lineas: [],
    });

    const matriz: Record<string, Record<string, CeldaMetricas>> = {};
    const totalPorFila: Record<string, CeldaMetricas> = {};
    const totalPorColumna: Record<string, CeldaMetricas> = {};
    const granTotal = crearCelda();

    filas.forEach((f) => {
      matriz[f] = {};
      totalPorFila[f] = crearCelda();
      columnas.forEach((c) => {
        matriz[f][c] = crearCelda();
      });
    });

    columnas.forEach((c) => {
      totalPorColumna[c] = crearCelda();
    });

    movimientosFiltrados.forEach((m) => {
      const f = String(m[agruparFila]);
      const c = String(m[agruparColumna]);

      const acumular = (celda: CeldaMetricas) => {
        celda.cantidad += m.cantidad_efectiva;
        celda.transferenciasIds.add(m.transferencia_id);
        celda.importe += m.importe;
        celda.lineas.push(m);
      };

      acumular(matriz[f][c]);
      acumular(totalPorFila[f]);
      acumular(totalPorColumna[c]);
      acumular(granTotal);
    });

    return { filas, columnas, matriz, totalPorFila, totalPorColumna, granTotal };
  }, [movimientosFiltrados, agruparFila, agruparColumna]);

  const intercambiarEjes = () => {
    const temp = agruparFila;
    setAgruparFila(agruparColumna);
    setAgruparColumna(temp);
    setFilasExpandidas({});
  };

  const toggleExpandirTodo = () => {
    const algunaAbierta = Object.values(filasExpandidas).some(Boolean);
    if (algunaAbierta) {
      setFilasExpandidas({});
    } else {
      const todas: Record<string, boolean> = {};
      datosPivot.filas.forEach((f) => {
        todas[f] = true;
      });
      setFilasExpandidas(todas);
    }
  };

  const exportarCSV = () => {
    const encabezados = [
      'Folio',
      'Estado',
      'Tipo Operacion',
      'Cliente / Proveedor',
      'Fecha Programada',
      'Codigo',
      'Producto',
      'Categoria',
      'Unidad',
      'Cantidad Efectiva',
      ...(esAdmin ? ['Importe ($)'] : []),
    ];

    const filasCsv = movimientosFiltrados.map((m) => [
      m.folio,
      m.estado,
      m.tipo_operacion,
      `"${m.contacto.replace(/"/g, '""')}"`,
      new Date(m.fecha_programada).toLocaleString('es-MX'),
      m.codigo_barras,
      `"${m.producto.replace(/"/g, '""')}"`,
      `"${m.categoria}"`,
      m.unidad_medida,
      m.cantidad_efectiva.toFixed(2),
      ...(esAdmin ? [m.importe.toFixed(2)] : []),
    ]);

    const contenido =
      '\uFEFF' + [encabezados.join(','), ...filasCsv.map((r) => r.join(','))].join('\n');
    const blob = new Blob([contenido], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const sufijoFecha = (fechaReferencia || new Date()).toISOString().slice(0, 10);
    link.href = url;
    link.download = `analisis_movimientos_${sufijoFecha}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Serie de datos para Gráfica (Barras y Pastel)
  const datosGrafico = useMemo(() => {
    const medidaGraf = medidas[0];
    return datosPivot.filas.map((f, idx) => {
      const celda = datosPivot.totalPorFila[f];
      const valor =
        medidaGraf === 'cantidad'
          ? celda.cantidad
          : medidaGraf === 'numero'
          ? celda.transferenciasIds.size
          : celda.importe;

      return {
        etiqueta: f,
        valor,
        color: PALETA_PASTEL_ODOO[idx % PALETA_PASTEL_ODOO.length],
      };
    });
  }, [datosPivot, medidas]);

  const formatearValorMedida = (val: number, medida: MedidaActiva) => {
    if (medida === 'importe') {
      return `$${val.toLocaleString('es-MX', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
    }
    if (medida === 'cantidad') {
      return val.toLocaleString('es-MX', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    }
    return String(Math.round(val));
  };

  const formatearCorto = (val: number, medida: MedidaActiva) => {
    if (medida === 'importe') {
      if (val >= 1000) return `$${(val / 1000).toFixed(2).replace('.', ',')}k`;
      return `$${val.toFixed(2).replace('.', ',')}`;
    }
    if (medida === 'cantidad') {
      if (val >= 1000) return `${(val / 1000).toFixed(2).replace('.', ',')}k`;
      return val.toFixed(2).replace('.', ',');
    }
    return String(Math.round(val));
  };

  if (!cargando && perfil && perfil.rol !== 'admin' && perfil.rol !== 'almacenista') {
    return (
      <div className="min-h-screen bg-[#F2F2F2] p-6">
        <div className="max-w-lg mx-auto roal-card p-6 text-xs space-y-3">
          <div className="font-bold text-rose-600 text-sm">Acceso restringido</div>
          <p className="text-neutral-600">
            Tu cuenta solo tiene acceso al portal de pedidos.
          </p>
          <button
            type="button"
            onClick={() => router.push('/pedidos')}
            className="roal-btn-primary px-4 py-2 cursor-pointer"
          >
            Ir a Levantar Pedido
          </button>
        </div>
      </div>
    );
  }

  const medidaGraficaActual = medidas[0];
  const etiquetaMedidaActual =
    medidaGraficaActual === 'cantidad'
      ? 'Cantidad'
      : medidaGraficaActual === 'numero'
      ? 'Órdenes'
      : 'Importe ($)';

  return (
    <div className="min-h-screen bg-[#F2F2F2] text-[#0D0D0D] flex flex-col">
      {/* BARRA SUPERIOR */}
      <div className="bg-[#FEFEFE] border-b border-neutral-200 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-xs relative z-30">
        <div>
          <h1 className="text-base font-bold text-[#0D0D0D]">Análisis de movimientos</h1>
          <p className="text-[11px] text-neutral-500">
            Agrupando <strong>{ETIQUETAS_AGRUPACION[agruparFila]}</strong>
            {vista === 'pivot' && (
              <>
                {' '}
                por <strong>{ETIQUETAS_AGRUPACION[agruparColumna]}</strong>
              </>
            )}
          </p>
        </div>

        {/* Buscador central con menú desplegable */}
        <div className="relative flex-1 max-w-2xl min-w-[260px]">
          <div className="flex items-center flex-wrap gap-1 border border-neutral-200 rounded-xl bg-[#FEFEFE] px-3 py-1.5 focus-within:border-[#BF8B2A]">
            <span aria-hidden="true" className="text-neutral-400 mr-1">🔍</span>

            {filtrosActivos.map((f) => (
              <span
                key={f}
                className="inline-flex items-center gap-1 bg-[#0D0D0D] text-[#F2CA50] text-[11px] font-semibold px-2 py-0.5 rounded-lg"
              >
                <span>{f}</span>
                <button
                  type="button"
                  aria-label={`Quitar filtro ${f}`}
                  onClick={() => toggleFiltro(f)}
                  className="hover:text-white font-bold"
                >
                  ×
                </button>
              </span>
            ))}

            {filtroFecha !== 'TODOS' && (
              <span className="inline-flex items-center gap-1 bg-[#F2CA50] text-[#0D0D0D] text-[11px] font-semibold px-2 py-0.5 rounded-lg">
                <span>
                  {filtroFecha === 'HOY'
                    ? 'Hoy'
                    : filtroFecha === 'SEMANA'
                    ? 'Últimos 7 días'
                    : 'Este mes'}
                </span>
                <button
                  type="button"
                  aria-label="Quitar filtro de fecha"
                  onClick={() => setFiltroFecha('TODOS')}
                  className="hover:opacity-70 font-bold"
                >
                  ×
                </button>
              </span>
            )}

            <span className="inline-flex items-center gap-1 bg-teal-50 text-[#017E84] border border-teal-200 text-[11px] font-semibold px-1.5 py-0.5 rounded-xs">
              <span>{ETIQUETAS_AGRUPACION[agruparFila]}</span>
            </span>

            <input
              type="text"
              placeholder="Buscar producto, folio o cliente..."
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="flex-1 min-w-[110px] text-xs focus:outline-none py-0.5 px-1"
            />

            <button
              type="button"
              onClick={() => {
                setMenuBusquedaAbierto(!menuBusquedaAbierto);
                setMenuMedidasAbierto(false);
              }}
              title="Filtros y Agrupar por"
              className="px-2 py-0.5 border-l border-slate-200 text-slate-600 hover:text-slate-900 font-bold"
            >
              ▼
            </button>
          </div>

          {/* MENÚ DESPLEGABLE (FILTROS | AGRUPAR POR) */}
          {menuBusquedaAbierto && (
            <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-300 rounded-xs shadow-xl grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 z-50 text-xs">
              {/* COLUMNA 1: FILTROS */}
              <div className="p-3 space-y-1">
                <div className="font-bold text-slate-800 flex items-center gap-1.5 pb-1.5">
                  <span className="text-[#714B67]">▼</span> Filtros
                </div>

                {(['Listo', 'Por hacer', 'Hecho'] as const).map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => toggleFiltro(item)}
                    className={`w-full text-left px-2.5 py-1.5 rounded-xs flex items-center justify-between ${
                      filtrosActivos.includes(item)
                        ? 'bg-purple-50 text-[#714B67] font-semibold'
                        : 'hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <span>{item}</span>
                    {filtrosActivos.includes(item) && <span>✓</span>}
                  </button>
                ))}

                <div className="border-t border-slate-100 my-1.5 pt-1.5 space-y-1">
                  {(['Entrante', 'Saliente', 'Inventario'] as const).map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => toggleFiltro(item)}
                      className={`w-full text-left px-2.5 py-1.5 rounded-xs flex items-center justify-between ${
                        filtrosActivos.includes(item)
                          ? 'bg-purple-50 text-[#714B67] font-semibold'
                          : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <span>{item}</span>
                      {filtrosActivos.includes(item) && <span>✓</span>}
                    </button>
                  ))}
                </div>

                <div className="border-t border-slate-100 my-1.5 pt-1.5">
                  <button
                    type="button"
                    onClick={() => toggleFiltro('Desechado')}
                    className={`w-full text-left px-2.5 py-1.5 rounded-xs flex items-center justify-between ${
                      filtrosActivos.includes('Desechado')
                        ? 'bg-purple-50 text-[#714B67] font-semibold'
                        : 'hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <span>Desechado</span>
                    {filtrosActivos.includes('Desechado') && <span>✓</span>}
                  </button>
                </div>

                <div className="border-t border-slate-100 pt-1.5">
                  <button
                    type="button"
                    onClick={() => setSubMenuFechaAbierto(!subMenuFechaAbierto)}
                    className="w-full text-left px-2.5 py-1.5 rounded-xs hover:bg-slate-50 text-slate-700 font-medium flex items-center justify-between"
                  >
                    <span>Fecha</span>
                    <span className="text-[10px]">{subMenuFechaAbierto ? '▲' : '▼'}</span>
                  </button>

                  {subMenuFechaAbierto && (
                    <div className="grid grid-cols-2 gap-1 pt-1.5 px-2">
                      {(
                        [
                          { id: 'TODOS', label: 'Todas' },
                          { id: 'HOY', label: 'Hoy' },
                          { id: 'SEMANA', label: 'Últimos 7 días' },
                          { id: 'MES', label: 'Este mes' },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setFiltroFecha(f.id)}
                          className={`px-2 py-1 rounded-xs text-[11px] border ${
                            filtroFecha === f.id
                              ? 'bg-[#017E84] text-white border-[#017E84] font-semibold'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* COLUMNA 2: AGRUPAR POR */}
              <div className="p-3 space-y-1 flex flex-col justify-between">
                <div className="space-y-1">
                  <div className="font-bold text-slate-800 flex items-center gap-1.5 pb-1.5">
                    <span className="text-[#017E84]">☰</span> Agrupar por
                  </div>

                  {(
                    [
                      { id: 'producto', label: 'Producto' },
                      { id: 'tipo_operacion', label: 'Tipo de operación' },
                      { id: 'recoleccion', label: 'Recolección' },
                      { id: 'estado', label: 'Estado' },
                      { id: 'fecha_creacion', label: 'Fecha de creación' },
                      { id: 'fecha', label: 'Fecha' },
                    ] as { id: CampoAgrupacion; label: string }[]
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setAgruparFila(item.id);
                        setFilasExpandidas({});
                        setBarraHover(null);
                        setRebanadaHover(null);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-xs flex items-center justify-between ${
                        agruparFila === item.id
                          ? 'bg-teal-50 text-[#017E84] font-semibold'
                          : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <span>{item.label}</span>
                      {agruparFila === item.id && <span>✓</span>}
                    </button>
                  ))}

                  {/* Grupo personalizado */}
                  <div className="border-t border-slate-100 pt-1.5 mt-1.5">
                    <button
                      type="button"
                      onClick={() => setSubMenuPersonalizadoAbierto(!subMenuPersonalizadoAbierto)}
                      className="w-full text-left px-2.5 py-1.5 rounded-xs bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium flex items-center justify-between"
                    >
                      <span>Grupo personalizado</span>
                      <span className="text-[10px]">
                        {subMenuPersonalizadoAbierto ? '▲' : '▼'}
                      </span>
                    </button>

                    {subMenuPersonalizadoAbierto && (
                      <div className="pt-1.5 pl-2 space-y-1">
                        {(
                          [
                            { id: 'categoria', label: 'Categoría de producto' },
                            { id: 'contacto', label: 'Cliente / Proveedor' },
                          ] as { id: CampoAgrupacion; label: string }[]
                        ).map((custom) => (
                          <button
                            key={custom.id}
                            type="button"
                            onClick={() => {
                              setAgruparFila(custom.id);
                              setFilasExpandidas({});
                              setBarraHover(null);
                              setRebanadaHover(null);
                            }}
                            className={`w-full text-left px-2.5 py-1 rounded-xs flex items-center justify-between ${
                              agruparFila === custom.id
                                ? 'bg-teal-50 text-[#017E84] font-semibold'
                                : 'hover:bg-slate-50 text-slate-600'
                            }`}
                          >
                            <span>{custom.label}</span>
                            {agruparFila === custom.id && <span>✓</span>}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setMenuBusquedaAbierto(false)}
                  className="mt-3 w-full border border-slate-200 text-slate-600 hover:text-slate-900 py-1 rounded-xs text-[11px] font-medium"
                >
                  Aplicar y cerrar
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Selector de 2 vistas: Tabla Dinámica y Gráfica */}
        <div className="flex items-center bg-[#F2F2F2] p-0.5 rounded-xl shrink-0">
          <button
            type="button"
            onClick={() => setVista('pivot')}
            className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition-colors ${
              vista === 'pivot'
                ? 'bg-[#0D0D0D] text-[#F2CA50] shadow-xs'
                : 'text-neutral-600 hover:text-[#0D0D0D]'
            }`}
          >
            <span aria-hidden="true">⊞</span>
            <span>Tabla dinámica</span>
          </button>
          <button
            type="button"
            onClick={() => setVista('grafico')}
            className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition-colors ${
              vista === 'grafico'
                ? 'bg-[#0D0D0D] text-[#F2CA50] shadow-xs'
                : 'text-neutral-600 hover:text-[#0D0D0D]'
            }`}
          >
            <span aria-hidden="true">📊</span>
            <span>Gráfica</span>
          </button>
        </div>
      </div>

      {/* BARRA SECUNDARIA */}
      <div className="bg-[#FEFEFE] border-b border-neutral-200 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setMenuMedidasAbierto(!menuMedidasAbierto);
                setMenuBusquedaAbierto(false);
              }}
              className="roal-btn-primary px-3.5 py-1.5 flex items-center gap-1.5 cursor-pointer"
            >
              <span>Medidas</span>
              <span aria-hidden="true" className="text-[10px]">▼</span>
            </button>

            {menuMedidasAbierto && (
              <div className="absolute left-0 top-full mt-1 w-52 bg-white border border-slate-300 rounded-xs shadow-lg py-1 z-40">
                <button
                  type="button"
                  onClick={() => toggleMedida('cantidad')}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-50 flex items-center justify-between"
                >
                  <span>Cantidad (Unidades)</span>
                  {medidas.includes('cantidad') && <span className="text-[#017E84] font-bold">✓</span>}
                </button>
                <button
                  type="button"
                  onClick={() => toggleMedida('numero')}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-50 flex items-center justify-between"
                >
                  <span>Número de órdenes</span>
                  {medidas.includes('numero') && <span className="text-[#017E84] font-bold">✓</span>}
                </button>
                {esAdmin && (
                  <button
                    type="button"
                    onClick={() => toggleMedida('importe')}
                    className="w-full text-left px-3 py-1.5 hover:bg-slate-50 flex items-center justify-between"
                  >
                    <span>Importe ($)</span>
                    {medidas.includes('importe') && (
                      <span className="text-[#017E84] font-bold">✓</span>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Controles exclusivos de TABLA DINÁMICA */}
          {vista === 'pivot' && (
            <>
              <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 px-2.5 py-1 rounded-xs">
                <span className="text-slate-500">Columnas:</span>
                <select
                  value={agruparColumna}
                  onChange={(e) => setAgruparColumna(e.target.value as CampoAgrupacion)}
                  className="bg-transparent font-semibold text-slate-800 focus:outline-none"
                >
                  {(Object.keys(ETIQUETAS_AGRUPACION) as CampoAgrupacion[]).map((campo) => (
                    <option key={campo} value={campo}>
                      {ETIQUETAS_AGRUPACION[campo]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center border border-slate-300 rounded-xs overflow-hidden bg-slate-50">
                <button
                  type="button"
                  onClick={intercambiarEjes}
                  title="Intercambiar filas y columnas"
                  className="px-2.5 py-1.5 hover:bg-slate-200 text-slate-700 font-medium"
                >
                  ⇄ Voltear ejes
                </button>
                <button
                  type="button"
                  onClick={toggleExpandirTodo}
                  title="Expandir o contraer todos los renglones"
                  className="px-2.5 py-1.5 border-l border-slate-300 hover:bg-slate-200 text-slate-700 font-medium"
                >
                  ✥ Expandir todo
                </button>
              </div>
            </>
          )}

          {/* Controles exclusivos de GRÁFICA (Solo Barras y Pastel) */}
          {vista === 'grafico' && (
            <div className="flex items-center border border-slate-300 rounded-xs overflow-hidden bg-slate-50">
              <button
                type="button"
                onClick={() => setTipoGrafico('barras')}
                className={`px-3 py-1.5 font-semibold flex items-center gap-1.5 transition ${
                  tipoGrafico === 'barras'
                    ? 'bg-teal-50 text-[#017E84] border-b-2 border-b-[#017E84]'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <svg
                  className="w-3.5 h-3.5"
                  viewBox="0 0 16 16"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <rect x="1.5" y="8" width="3" height="6.5" rx="0.5" />
                  <rect x="6.5" y="3" width="3" height="11.5" rx="0.5" />
                  <rect x="11.5" y="6" width="3" height="8.5" rx="0.5" />
                </svg>
                <span>Barras</span>
              </button>
              <button
                type="button"
                onClick={() => setTipoGrafico('pastel')}
                className={`px-3 py-1.5 font-semibold border-l border-slate-300 flex items-center gap-1.5 transition ${
                  tipoGrafico === 'pastel'
                    ? 'bg-teal-50 text-[#017E84] border-b-2 border-b-[#017E84]'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <svg
                  className="w-3.5 h-3.5"
                  viewBox="0 0 16 16"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M7.5 1.5A6.5 6.5 0 1 0 14 8.5H7.5V1.5Z" />
                  <path d="M9 1.5v5.5h5.5A6.5 6.5 0 0 0 9 1.5Z" />
                </svg>
                <span>Pastel</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={exportarCSV}
            className="border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium px-3 py-1.5 rounded-xs"
          >
            ⬇ Exportar Excel (CSV)
          </button>
        </div>

        <div className="text-[11px] text-slate-500">
          <strong>{movimientosFiltrados.length}</strong> registros encontrados
        </div>
      </div>

      {/* CONTENIDO PRINCIPAL */}
      <div className="p-4 flex-1">
        {/* === VISTA 1: TABLA DINÁMICA === */}
        {vista === 'pivot' && (
          <div className="roal-card overflow-x-auto">
            {cargando && movimientos.length === 0 ? (
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                    <th className="py-2.5 px-3 text-left">{ETIQUETAS_AGRUPACION[agruparFila]}</th>
                    <th className="py-2.5 px-3 text-right">Cantidad</th>
                    <th className="py-2.5 px-3 text-right">Órdenes</th>
                    <th className="py-2.5 px-3 text-right">Total General</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  <SkeletonFilasTabla columnas={4} filas={8} />
                </tbody>
              </table>
            ) : movimientosFiltrados.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400">
                No hay movimientos que coincidan con los filtros seleccionados.
              </div>
            ) : (
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700">
                    <th
                      rowSpan={2}
                      className="py-2.5 px-3 text-left font-bold border-r border-slate-200 min-w-[230px] align-bottom"
                    >
                      {ETIQUETAS_AGRUPACION[agruparFila]}
                    </th>
                    {datosPivot.columnas.map((col) => (
                      <th
                        key={col}
                        colSpan={medidas.length}
                        className="py-2 px-3 text-center font-bold border-r border-slate-200 bg-slate-100/70"
                      >
                        {col}
                      </th>
                    ))}
                    <th
                      colSpan={medidas.length}
                      className="py-2 px-3 text-center font-bold bg-slate-100 text-slate-900"
                    >
                      Total General
                    </th>
                  </tr>

                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    {datosPivot.columnas.map((col) =>
                      medidas.map((m) => (
                        <th
                          key={`${col}-${m}`}
                          className="py-1.5 px-3 text-right border-r border-slate-200 whitespace-nowrap"
                        >
                          {m === 'cantidad'
                            ? 'Cantidad'
                            : m === 'numero'
                            ? 'Órdenes'
                            : 'Importe ($)'}
                        </th>
                      ))
                    )}
                    {medidas.map((m) => (
                      <th
                        key={`total-${m}`}
                        className="py-1.5 px-3 text-right bg-slate-100/60 whitespace-nowrap"
                      >
                        {m === 'cantidad'
                          ? 'Cantidad'
                          : m === 'numero'
                          ? 'Órdenes'
                          : 'Importe ($)'}
                      </th>
                    ))}
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-200">
                  {/* Gran Total superior */}
                  <tr className="bg-teal-50/40 font-bold text-slate-900">
                    <td className="py-2.5 px-3 border-r border-slate-200">Total</td>
                    {datosPivot.columnas.map((col) => {
                      const c = datosPivot.totalPorColumna[col];
                      return medidas.map((m) => (
                        <td
                          key={`gt-${col}-${m}`}
                          className="py-2.5 px-3 text-right border-r border-slate-200"
                        >
                          {formatearValorMedida(
                            m === 'cantidad'
                              ? c.cantidad
                              : m === 'numero'
                              ? c.transferenciasIds.size
                              : c.importe,
                            m
                          )}
                        </td>
                      ));
                    })}
                    {medidas.map((m) => (
                      <td key={`gt-all-${m}`} className="py-2.5 px-3 text-right bg-teal-50/70">
                        {formatearValorMedida(
                          m === 'cantidad'
                            ? datosPivot.granTotal.cantidad
                            : m === 'numero'
                            ? datosPivot.granTotal.transferenciasIds.size
                            : datosPivot.granTotal.importe,
                          m
                        )}
                      </td>
                    ))}
                  </tr>

                  {/* Renglones dinámicos */}
                  {datosPivot.filas.map((fila) => {
                    const abierta = Boolean(filasExpandidas[fila]);
                    const totFila = datosPivot.totalPorFila[fila];

                    return (
                      <Fragment key={fila}>
                        <tr
                          onClick={() =>
                            setFilasExpandidas((prev) => ({ ...prev, [fila]: !prev[fila] }))
                          }
                          className="hover:bg-slate-50 cursor-pointer"
                        >
                          <td className="py-2 px-3 pl-5 border-r border-slate-200 font-semibold text-slate-800">
                            <span className="inline-block w-4 text-center bg-slate-700 text-white text-[10px] rounded-xs mr-2">
                              {abierta ? '−' : '+'}
                            </span>
                            {fila}
                          </td>

                          {datosPivot.columnas.map((col) => {
                            const celda = datosPivot.matriz[fila][col];
                            const vacia = celda.lineas.length === 0;
                            return medidas.map((m) => (
                              <td
                                key={`${fila}-${col}-${m}`}
                                className="py-2 px-3 text-right border-r border-slate-200 text-slate-700"
                              >
                                {vacia
                                  ? '—'
                                  : formatearValorMedida(
                                      m === 'cantidad'
                                        ? celda.cantidad
                                        : m === 'numero'
                                        ? celda.transferenciasIds.size
                                        : celda.importe,
                                      m
                                    )}
                              </td>
                            ));
                          })}

                          {medidas.map((m) => (
                            <td
                              key={`${fila}-tot-${m}`}
                              className="py-2 px-3 text-right font-bold bg-slate-50/70 text-slate-900"
                            >
                              {formatearValorMedida(
                                m === 'cantidad'
                                  ? totFila.cantidad
                                  : m === 'numero'
                                  ? totFila.transferenciasIds.size
                                  : totFila.importe,
                                m
                              )}
                            </td>
                          ))}
                        </tr>

                        {abierta &&
                          totFila.lineas.map((lin) => (
                            <tr
                              key={`sub-${lin.id}`}
                              onClick={() => router.push(`/operaciones/${lin.transferencia_id}`)}
                              className="bg-slate-50/70 hover:bg-amber-50/60 cursor-pointer text-[11px] text-slate-600"
                            >
                              <td className="py-1.5 px-3 pl-11 border-r border-slate-200">
                                <span className="font-mono text-[#017E84] font-semibold mr-1.5">
                                  {lin.folio}
                                </span>
                                <span>{lin.producto}</span>
                                <span className="text-slate-400 ml-1">({lin.contacto})</span>
                              </td>

                              {datosPivot.columnas.map((col) => {
                                const pertenece = String(lin[agruparColumna]) === col;
                                return medidas.map((m) => (
                                  <td
                                    key={`sub-${lin.id}-${col}-${m}`}
                                    className="py-1.5 px-3 text-right border-r border-slate-200"
                                  >
                                    {!pertenece
                                      ? ''
                                      : formatearValorMedida(
                                          m === 'cantidad'
                                            ? lin.cantidad_efectiva
                                            : m === 'numero'
                                            ? 1
                                            : lin.importe,
                                          m
                                        )}
                                  </td>
                                ));
                              })}

                              {medidas.map((m) => (
                                <td
                                  key={`sub-tot-${lin.id}-${m}`}
                                  className="py-1.5 px-3 text-right bg-slate-100/40"
                                >
                                  {formatearValorMedida(
                                    m === 'cantidad'
                                      ? lin.cantidad_efectiva
                                      : m === 'numero'
                                      ? 1
                                      : lin.importe,
                                    m
                                  )}
                                </td>
                              ))}
                            </tr>
                          ))}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* === VISTA 2: GRÁFICA === */}
        {vista === 'grafico' && (
          <div className="roal-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-800">
                  {etiquetaMedidaActual} por {ETIQUETAS_AGRUPACION[agruparFila]}
                </h2>
                <p className="text-[11px] text-slate-500">
                  Pasa el cursor sobre una barra o rebanada para ver su detalle exacto.
                </p>
              </div>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-xs bg-slate-100 text-slate-700">
                Total:{' '}
                {formatearValorMedida(
                  datosGrafico.reduce((acc, d) => acc + d.valor, 0),
                  medidaGraficaActual
                )}
              </span>
            </div>

            {cargando && movimientos.length === 0 ? (
              <SkeletonListaCompacta filas={6} />
            ) : datosGrafico.length === 0 ? (
              <div className="p-12 text-center text-xs text-slate-400">
                No hay datos para graficar con los filtros seleccionados.
              </div>
            ) : (
              <>
                {/* 1. GRÁFICO DE BARRAS ESTILO ODOO (Barras azules redondeadas + etiquetas inclinadas + eje Y) */}
                {tipoGrafico === 'barras' && (
                  <div className="relative overflow-x-auto pt-4 pb-2">
                    {(() => {
                      const sumaTotal = datosGrafico.reduce((a, b) => a + b.valor, 0);
                      const maxBruto = Math.max(...datosGrafico.map((d) => d.valor), 1);
                      // Escala redondeada limpia en eje Y (0, mitad, techo)
                      const paso = Math.pow(10, Math.floor(Math.log10(maxBruto))) / 2;
                      const techoY = Math.ceil(maxBruto / paso) * paso;
                      const marcasY = [0, techoY * 0.25, techoY * 0.5, techoY * 0.75, techoY];

                      const anchoPorBarra = 48;
                      const margenIzq = 64;
                      const margenDer = 24;
                      const margenSup = 24;
                      const altoArea = 280;
                      const margenInf = 120;
                      const anchoTotal = Math.max(
                        datosGrafico.length * anchoPorBarra + margenIzq + margenDer,
                        720
                      );
                      const anchoCol = (anchoTotal - margenIzq - margenDer) / datosGrafico.length;

                      return (
                        <div className="relative inline-block min-w-full">
                          <svg
                            width={anchoTotal}
                            height={margenSup + altoArea + margenInf}
                            className="block select-none"
                          >
                            {/* Líneas guía horizontales y etiquetas eje Y */}
                            {marcasY.map((valY) => {
                              const y = margenSup + altoArea - (valY / techoY) * altoArea;
                              return (
                                <g key={valY}>
                                  <line
                                    x1={margenIzq}
                                    y1={y}
                                    x2={anchoTotal - margenDer}
                                    y2={y}
                                    stroke="#e2e8f0"
                                    strokeWidth="1"
                                  />
                                  <text
                                    x={margenIzq - 8}
                                    y={y + 4}
                                    textAnchor="end"
                                    className="fill-slate-500 text-[11px]"
                                  >
                                    {formatearCorto(valY, medidaGraficaActual)}
                                  </text>
                                </g>
                              );
                            })}

                            {/* Barras azules con esquinas superiores redondeadas y etiquetas diagonales */}
                            {datosGrafico.map((item, idx) => {
                              const hBarra = Math.max(
                                (item.valor / techoY) * altoArea,
                                item.valor > 0 ? 4 : 0
                              );
                              const wBarra = Math.min(anchoCol * 0.68, 34);
                              const xCentro = margenIzq + idx * anchoCol + anchoCol / 2;
                              const xBarra = xCentro - wBarra / 2;
                              const yBarra = margenSup + altoArea - hBarra;
                              const activo = barraHover === idx;
                              const etiquetaCorta =
                                item.etiqueta.length > 26
                                  ? `${item.etiqueta.slice(0, 25)}...`
                                  : item.etiqueta;

                              return (
                                <g
                                  key={item.etiqueta}
                                  onMouseEnter={() => setBarraHover(idx)}
                                  onMouseLeave={() => setBarraHover(null)}
                                  className="cursor-pointer"
                                >
                                  {/* Área invisible para facilitar hover en barras bajitas */}
                                  <rect
                                    x={margenIzq + idx * anchoCol}
                                    y={margenSup}
                                    width={anchoCol}
                                    height={altoArea}
                                    fill="transparent"
                                  />

                                  {/* Barra azul estilo Odoo */}
                                  {hBarra > 0 && (
                                    <rect
                                      x={xBarra}
                                      y={yBarra}
                                      width={wBarra}
                                      height={hBarra}
                                      rx={4}
                                      ry={4}
                                      fill={activo ? '#2563eb' : '#409eff'}
                                      className="transition-colors duration-150"
                                    />
                                  )}

                                  {/* Etiqueta inclinada en el eje X para nombres largos */}
                                  <text
                                    x={xCentro}
                                    y={margenSup + altoArea + 14}
                                    textAnchor="end"
                                    transform={`rotate(-22 ${xCentro} ${margenSup + altoArea + 14})`}
                                    className={`text-[11px] ${
                                      activo ? 'fill-slate-950 font-bold' : 'fill-slate-600'
                                    }`}
                                  >
                                    {etiquetaCorta}
                                  </text>
                                </g>
                              );
                            })}
                          </svg>

                          {/* Tooltip flotante oscuro estilo Odoo */}
                          {barraHover !== null && datosGrafico[barraHover] && (
                            <div className="fixed bottom-6 right-6 bg-[#2c3036] text-white rounded-md shadow-xl px-3.5 py-2.5 text-xs z-50 border border-slate-600 pointer-events-none">
                              <div className="font-bold text-slate-200 mb-1">
                                {etiquetaMedidaActual}
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="w-3 h-3 rounded-xs bg-[#409eff] inline-block shrink-0" />
                                <span className="text-slate-200">
                                  {datosGrafico[barraHover].etiqueta}
                                </span>
                                <span className="font-bold text-white ml-1">
                                  {formatearCorto(
                                    datosGrafico[barraHover].valor,
                                    medidaGraficaActual
                                  )}{' '}
                                  (
                                  {sumaTotal > 0
                                    ? (
                                        (datosGrafico[barraHover].valor / sumaTotal) *
                                        100
                                      ).toFixed(2)
                                    : '0.00'}
                                  %)
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* 2. GRÁFICO DE PASTEL ESTILO ODOO (Rebanada desprendible + tooltip + leyenda derecha) */}
                {tipoGrafico === 'pastel' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center py-4">
                    {(() => {
                      const sumaTotal = datosGrafico.reduce((a, b) => a + b.valor, 0);
                      const validos = datosGrafico.filter((d) => d.valor > 0);

                      if (sumaTotal <= 0 || validos.length === 0) {
                        return (
                          <div className="lg:col-span-12 text-center text-slate-400 py-10 text-xs">
                            Todos los valores seleccionados son 0; no se puede trazar el pastel.
                          </div>
                        );
                      }

                      const cx = 210;
                      const cy = 210;
                      const radio = 175;
                      let anguloActual = -Math.PI / 2;

                      const rebanadas = validos.map((item, idx) => {
                        const fraccion = item.valor / sumaTotal;
                        const anguloFin = anguloActual + fraccion * Math.PI * 2;
                        const anguloMedio = (anguloActual + anguloFin) / 2;

                        const x1 = cx + radio * Math.cos(anguloActual);
                        const y1 = cy + radio * Math.sin(anguloActual);
                        const x2 = cx + radio * Math.cos(anguloFin);
                        const y2 = cy + radio * Math.sin(anguloFin);
                        const arcoGrande = fraccion > 0.5 ? 1 : 0;

                        const dPath =
                          validos.length === 1
                            ? `M ${cx} ${cy - radio} A ${radio} ${radio} 0 1 1 ${cx - 0.01} ${
                                cy - radio
                              } Z`
                            : `M ${cx} ${cy} L ${x1} ${y1} A ${radio} ${radio} 0 ${arcoGrande} 1 ${x2} ${y2} Z`;

                        const desplazamiento = rebanadaHover === idx ? 14 : 0;
                        const tx = desplazamiento * Math.cos(anguloMedio);
                        const ty = desplazamiento * Math.sin(anguloMedio);

                        anguloActual = anguloFin;

                        return {
                          ...item,
                          idx,
                          dPath,
                          tx,
                          ty,
                          porcentaje: (fraccion * 100).toFixed(2),
                        };
                      });

                      const activa =
                        rebanadaHover !== null && rebanadas[rebanadaHover]
                          ? rebanadas[rebanadaHover]
                          : null;

                      return (
                        <>
                          {/* Pastel SVG interactivo */}
                          <div className="lg:col-span-8 flex flex-col items-center justify-center relative">
                            <svg
                              viewBox="0 0 420 420"
                              className="w-full max-w-[400px] h-auto overflow-visible"
                            >
                              {rebanadas.map((r) => (
                                <path
                                  key={r.etiqueta}
                                  d={r.dPath}
                                  fill={r.color}
                                  stroke="#ffffff"
                                  strokeWidth={rebanadaHover === r.idx ? 2.5 : 0.8}
                                  transform={`translate(${r.tx}, ${r.ty})`}
                                  onMouseEnter={() => setRebanadaHover(r.idx)}
                                  onMouseLeave={() => setRebanadaHover(null)}
                                  className="cursor-pointer transition-transform duration-150"
                                />
                              ))}
                            </svg>

                            {/* Tooltip oscuro flotante estilo Odoo */}
                            {activa && (
                              <div className="mt-2 bg-[#2c3036] text-white rounded-md shadow-xl px-3.5 py-2.5 text-xs border border-slate-600">
                                <div className="font-bold text-slate-200 mb-1">
                                  {etiquetaMedidaActual}
                                </div>
                                <div className="flex items-center gap-2">
                                  <span
                                    style={{ backgroundColor: activa.color }}
                                    className="w-3 h-3 rounded-xs inline-block shrink-0"
                                  />
                                  <span className="text-slate-100">{activa.etiqueta}</span>
                                  <span className="font-bold text-white ml-1">
                                    {formatearCorto(activa.valor, medidaGraficaActual)} (
                                    {activa.porcentaje}%)
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Leyenda lateral con pastillas de color estilo Odoo */}
                          <div className="lg:col-span-4 max-h-96 overflow-y-auto pr-2 space-y-1.5 border-l border-slate-100 pl-4">
                            {rebanadas.map((r) => (
                              <div
                                key={r.etiqueta}
                                onMouseEnter={() => setRebanadaHover(r.idx)}
                                onMouseLeave={() => setRebanadaHover(null)}
                                className={`flex items-center justify-between gap-2 text-xs px-2 py-1 rounded-xs cursor-pointer transition ${
                                  rebanadaHover === r.idx
                                    ? 'bg-slate-100 font-bold text-slate-900'
                                    : 'text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    style={{ backgroundColor: r.color }}
                                    className="w-4 h-2.5 rounded-full shrink-0 inline-block"
                                  />
                                  <span className="truncate" title={r.etiqueta}>
                                    {r.etiqueta}
                                  </span>
                                </div>
                                <span className="text-[11px] text-slate-500 shrink-0">
                                  {r.porcentaje}%
                                </span>
                              </div>
                            ))}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function AnalisisMovimientosPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#f9fafb] text-[#374151]">
          <div className="bg-white border-b border-slate-200 px-4 py-2.5 text-xs">
            <h1 className="text-[15px] font-semibold text-slate-800">Análisis de movimientos</h1>
          </div>
          <div className="p-4">
            <div className="bg-white border border-slate-200 rounded-xs shadow-2xs overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <tbody className="divide-y divide-slate-200">
                  <SkeletonFilasTabla columnas={4} filas={8} />
                </tbody>
              </table>
            </div>
          </div>
        </div>
      }
    >
      <AnalisisMovimientosContenido />
    </Suspense>
  );
}