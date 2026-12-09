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
import { Transferencia } from '../../types/stock';

function ListaOperacionesVista({
  tipoParam,
  filtroParam,
}: {
  tipoParam: 'ENTRADA' | 'SALIDA' | null;
  filtroParam: string | null;
}) {
  const router = useRouter();
  const claveCache = tipoParam ? `operaciones_${tipoParam}` : 'operaciones_TODAS';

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
        const data = await inventarioService.listarTransferencias(tipoParam || undefined);
        if (!cancelado) {
          setFechaHoy(new Date());
          setTransferencias(data);
          guardarCache(claveCache, data);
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
        router.push(`/operaciones/${data.id}`);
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
        return 'bg-emerald-100 text-emerald-800';
      case 'Disponible':
        return 'bg-teal-100 text-teal-800';
      case 'Cancelado':
        return 'bg-red-100 text-red-700';
      default:
        return 'bg-slate-100 text-slate-700';
    }
  };

  return (
    <div className="min-h-screen bg-[#f9fafb] text-[#374151]">
      {/* Barra superior */}
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            onClick={handleCrear}
            className="bg-[#714B67] hover:bg-[#5d3d54] text-white text-xs font-semibold px-3 py-1.5 rounded-xs"
          >
            Nuevo
          </button>
          <div>
            <div className="flex items-center gap-1 text-[11px]">
              <button
                onClick={() => router.push('/')}
                className="text-[#017E84] hover:underline"
              >
                Resumen de inventario
              </button>
              <span className="text-slate-400">/</span>
              <span className="text-slate-600">{titulo}</span>
            </div>
            <h1 className="text-sm font-semibold text-slate-800">{titulo}</h1>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <input
            type="text"
            placeholder="Buscar folio, contacto u origen..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="border border-slate-300 rounded-xs px-2.5 py-1 text-xs w-56 focus:outline-none focus:border-[#017E84]"
          />
          <span className="text-xs text-slate-500">
            {transferenciasFiltradas.length} registros
          </span>
        </div>
      </div>

      {/* Tabla */}
      <div className="p-4">
        <div className="bg-white border border-slate-200 rounded-xs overflow-x-auto shadow-2xs">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 font-semibold">
                <th className="py-2.5 px-3">Referencia</th>
                <th className="py-2.5 px-3">Tipo</th>
                <th className="py-2.5 px-3">Contacto</th>
                <th className="py-2.5 px-3">Fecha programada</th>
                <th className="py-2.5 px-3">Documento origen</th>
                <th className="py-2.5 px-3">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cargando && transferencias.length === 0 ? (
                <SkeletonFilasTabla columnas={6} filas={8} />
              ) : transferenciasFiltradas.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-xs text-slate-500">
                    No hay movimientos registrados. Haz clic en <strong>Nuevo</strong> para crear uno.
                  </td>
                </tr>
              ) : (
                transferenciasFiltradas.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => router.push(`/operaciones/${t.id}`)}
                    className="hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="py-2.5 px-3 font-semibold text-[#017E84]">{t.folio}</td>
                    <td className="py-2.5 px-3 text-slate-600">
                      {t.tipo === 'ENTRADA' ? 'Recepción' : 'Entrega'}
                    </td>
                    <td className="py-2.5 px-3">{t.contacto || '-'}</td>
                    <td className="py-2.5 px-3">
                      {t.fecha_programada
                        ? new Date(t.fecha_programada).toLocaleDateString('es-MX')
                        : '-'}
                    </td>
                    <td className="py-2.5 px-3">{t.documento_origen || '-'}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${badgeEstado(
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
        <div className="min-h-screen bg-[#f9fafb] text-[#374151]">
          <div className="bg-white border-b border-slate-200 px-4 py-2 flex items-center justify-between">
            <h1 className="text-sm font-semibold text-slate-800">Operaciones</h1>
          </div>
          <div className="p-4">
            <div className="bg-white border border-slate-200 rounded-xs overflow-x-auto shadow-2xs">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 font-semibold">
                    <th className="py-2.5 px-3">Referencia</th>
                    <th className="py-2.5 px-3">Tipo</th>
                    <th className="py-2.5 px-3">Contacto</th>
                    <th className="py-2.5 px-3">Fecha programada</th>
                    <th className="py-2.5 px-3">Documento origen</th>
                    <th className="py-2.5 px-3">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <SkeletonFilasTabla columnas={6} filas={8} />
                </tbody>
              </table>
            </div>
          </div>
        </div>
      }
    >
      <ListaOperacionesContent />
    </Suspense>
  );
}