'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { inventarioService } from '../../services/stockService';
import { Transferencia } from '../../types/stock';

function ListaOperacionesContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tipoParam = searchParams.get('tipo') as 'ENTRADA' | 'SALIDA' | null;

  const [transferencias, setTransferencias] = useState<Transferencia[]>([]);
  const [cargando, setCargando] = useState(true);
  const [busqueda, setBusqueda] = useState('');

  const cargar = async () => {
    try {
      setCargando(true);
      const data = await inventarioService.listarTransferencias(tipoParam || undefined);
      setTransferencias(data);
    } catch (error) {
      console.error('Error al cargar transferencias:', error);
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    cargar();
  }, [tipoParam]);

  const handleCrear = async () => {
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

    if (data) {
      router.push(`/operaciones/${data.id}`);
    }
  };

  const transferenciasFiltradas = transferencias.filter(
    (t) =>
      t.folio.toLowerCase().includes(busqueda.toLowerCase()) ||
      (t.contacto || '').toLowerCase().includes(busqueda.toLowerCase()) ||
      (t.documento_origen || '').toLowerCase().includes(busqueda.toLowerCase())
  );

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
          {cargando ? (
            <div className="p-6 text-xs text-slate-500">Cargando movimientos...</div>
          ) : transferenciasFiltradas.length === 0 ? (
            <div className="p-6 text-xs text-slate-500">
              No hay movimientos registrados. Haz clic en <strong>Nuevo</strong> para crear uno.
            </div>
          ) : (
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
                {transferenciasFiltradas.map((t) => (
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
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

export default function OperacionesPage() {
  return (
    <Suspense fallback={<div className="p-6 text-xs text-slate-500">Cargando...</div>}>
      <ListaOperacionesContent />
    </Suspense>
  );
}