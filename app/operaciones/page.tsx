'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  finalizarCargaGlobal,
  guardarCache,
  iniciarCargaGlobal,
  invalidarCache,
  obtenerCache,
} from '../../lib/cache';
import { SkeletonFilasTabla } from '../../components/SkeletonTabla';
import { inventarioService } from '../../services/stockService';
import { Perfil, Transferencia } from '../../types/stock';

function ListaOperacionesVista({
  tipoParam,
  filtroParam,
}: {
  tipoParam: 'ENTRADA' | 'SALIDA' | null;
  filtroParam: string | null;
}) {
  const router = useRouter();
  const claveCache = tipoParam ? `operaciones_${tipoParam}` : 'operaciones_TODAS';

  const [perfil, setPerfil] = useState<Perfil | null>(() => obtenerCache<Perfil>('perfil_actual'));
  const [transferencias, setTransferencias] = useState<Transferencia[]>(
    () => obtenerCache<Transferencia[]>(claveCache) || []
  );
  const [cargando, setCargando] = useState(() => !obtenerCache<Transferencia[]>(claveCache));
  const [busqueda, setBusqueda] = useState('');
  const [fechaHoy, setFechaHoy] = useState<Date | null>(null);

  useEffect(() => {
    let cancelado = false;

    const cargar = async () => {
      iniciarCargaGlobal();
      try {
        const [{ perfil: p }, data] = await Promise.all([
          inventarioService.obtenerSesionYPerfil(),
          inventarioService.listarTransferencias(tipoParam || undefined),
        ]);
        if (!cancelado) {
          setPerfil(p);
          if (p) guardarCache('perfil_actual', p);
          setFechaHoy(new Date());
          if (p?.rol === 'admin' || p?.rol === 'almacenista') {
            setTransferencias(data);
            guardarCache(claveCache, data);
          } else {
            setTransferencias([]);
          }
        }
      } catch (error) {
        console.error('Error al cargar transferencias:', error);
      } finally {
        if (!cancelado) {
          setCargando(false);
        }
        finalizarCargaGlobal();
      }
    };

    void cargar();
    return () => {
      cancelado = true;
    };
  }, [tipoParam, claveCache]);

  const handleCrear = async () => {
    iniciarCargaGlobal();
    try {
      const { user, perfil } = await inventarioService.obtenerSesionYPerfil();
      const email = perfil?.email || user?.email;
      if (!email) {
        alert('No se detectó una sesión activa.');
        return;
      }

      const tipo = tipoParam || 'ENTRADA';
      const { data, error } = await inventarioService.crearTransferencia(
        tipo,
        email,
        perfil?.nombre || email
      );

      if (error) {
        alert('Error al crear documento: ' + error.message);
        return;
      }

      invalidarCache('operaciones*', 'pedidos_recientes', 'movimientos_reporte');
      if (data) {
        router.push(`/operaciones/detalle?id=${data.id}`);
      }
    } finally {
      finalizarCargaGlobal();
    }
  };

  const transferenciasFiltradas = transferencias.filter((t) => {
    const q = busqueda.toLowerCase();
    const coincideTexto =
      t.folio.toLowerCase().includes(q) ||
      (t.contacto || '').toLowerCase().includes(q) ||
      (t.documento_origen || '').toLowerCase().includes(q);

    if (!coincideTexto) return false;

    if (!filtroParam) return true;

    const esPendiente = t.estado === 'Borrador' || t.estado === 'Disponible';
    if (filtroParam === 'pendientes') return esPendiente;
    if (filtroParam === 'espera') return t.estado === 'Borrador';

    if (!fechaHoy) return true;

    const hoy = new Date(fechaHoy);
    hoy.setHours(0, 0, 0, 0);
    const fecha = t.fecha_programada ? new Date(t.fecha_programada) : new Date(fechaHoy);
    fecha.setHours(0, 0, 0, 0);

    if (filtroParam === 'demora') return esPendiente && fecha.getTime() < hoy.getTime();
    if (filtroParam === 'hoy') return esPendiente && fecha.getTime() === hoy.getTime();
    if (filtroParam === 'proximas') return esPendiente && fecha.getTime() > hoy.getTime();

    return true;
  });

  const titulo =
    tipoParam === 'ENTRADA'
      ? 'Recepciones'
      : tipoParam === 'SALIDA'
        ? 'Órdenes de entrega'
        : 'Transferencias';

  const badgeEstado = (estado: Transferencia['estado']) => {
    switch (estado) {
      case 'Hecho':
        return 'bg-emerald-50 text-emerald-700';
      case 'Disponible':
        return 'bg-[#F2CA50]/25 text-[#0D0D0D]';
      case 'Cancelado':
        return 'bg-rose-50 text-rose-600';
      default:
        return 'bg-[#F2F2F2] text-neutral-600';
    }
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

  return (
    <div className="min-h-screen bg-[#F2F2F2] text-[#0D0D0D]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Cabecera estilo SaaS */}
        <div className="roal-card p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={handleCrear}
              className="roal-btn-primary text-xs px-4 py-2 cursor-pointer"
            >
              + Nueva
            </button>
            <div>
              <div className="flex items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => router.push('/')}
                  className="text-[#BF8B2A] hover:text-[#0D0D0D] font-semibold"
                >
                  ← Resumen de inventario
                </button>
                <span className="text-neutral-300">/</span>
                <span className="text-neutral-500">{titulo}</span>
              </div>
              <h1 className="text-lg font-bold text-[#0D0D0D] tracking-tight">{titulo}</h1>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <input
              type="search"
              name="busqueda_operaciones"
              aria-label="Buscar operaciones por folio, contacto u origen"
              placeholder="Buscar folio, contacto u origen…"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="border border-neutral-200 bg-[#FEFEFE] rounded-xl px-3.5 py-2 text-xs w-60 focus-visible:outline-none focus-visible:border-[#BF8B2A] focus-visible:ring-2 focus-visible:ring-[#F2CA50]/30"
            />
            <span className="text-xs text-neutral-500 tabular-nums font-medium">
              {transferenciasFiltradas.length} registros
            </span>
          </div>
        </div>

        {/* Tabla */}
        <div className="roal-card overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-neutral-100 text-neutral-500 font-semibold">
                <th className="py-3.5 px-4">Referencia</th>
                <th className="py-3.5 px-4">Tipo</th>
                <th className="py-3.5 px-4">Contacto</th>
                <th className="py-3.5 px-4">Fecha programada</th>
                <th className="py-3.5 px-4">Documento origen</th>
                <th className="py-3.5 px-4 text-right">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {cargando && transferencias.length === 0 ? (
                <SkeletonFilasTabla columnas={6} filas={8} />
              ) : transferenciasFiltradas.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-xs text-neutral-400">
                    No hay movimientos registrados. Haz clic en <strong>+ Nueva</strong> para crear uno.
                  </td>
                </tr>
              ) : (
                transferenciasFiltradas.map((t) => (
                  <tr
                    key={t.id}
                    tabIndex={0}
                    onClick={() => router.push(`/operaciones/detalle?id=${t.id}`)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        router.push(`/operaciones/detalle?id=${t.id}`);
                      }
                    }}
                    className="hover:bg-[#F2CA50]/10 cursor-pointer transition-colors"
                  >
                    <td className="py-3.5 px-4 font-bold text-[#0D0D0D]">{t.folio}</td>
                    <td className="py-3.5 px-4 text-neutral-600">
                      {t.tipo === 'ENTRADA' ? 'Recepción' : t.tipo === 'AJUSTE' ? 'Ajuste' : 'Entrega'}
                    </td>
                    <td className="py-3.5 px-4 text-neutral-700">{t.contacto || '—'}</td>
                    <td className="py-3.5 px-4 tabular-nums text-neutral-500">
                      {t.fecha_programada
                        ? new Date(t.fecha_programada).toLocaleDateString('es-MX')
                        : '—'}
                    </td>
                    <td className="py-3.5 px-4 text-neutral-500">{t.documento_origen || '—'}</td>
                    <td className="py-3.5 px-4 text-right">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${badgeEstado(
                          t.estado
                        )}`}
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
    </div>
  );
}

function ListaOperacionesContent() {
  const searchParams = useSearchParams();
  const tipoParam = searchParams.get('tipo') as 'ENTRADA' | 'SALIDA' | null;
  const filtroParam = searchParams.get('filtro');
  const claveVista = tipoParam || 'TODAS';

  return (
    <ListaOperacionesVista
      key={claveVista}
      tipoParam={tipoParam}
      filtroParam={filtroParam}
    />
  );
}

export default function OperacionesPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F2F2F2] p-6">
          <div className="max-w-7xl mx-auto roal-card overflow-x-auto">
            <table className="w-full text-left text-xs">
              <tbody className="divide-y divide-neutral-100">
                <SkeletonFilasTabla columnas={6} filas={8} />
              </tbody>
            </table>
          </div>
        </div>
      }
    >
      <ListaOperacionesContent />
    </Suspense>
  );
}