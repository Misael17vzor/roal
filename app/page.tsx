'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { inventarioService } from '../services/stockService';
import { Perfil, Transferencia } from '../types/stock';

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

  // Mientras no haya montado en cliente, devolvemos conteo base sin llamar new Date() en render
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
  tipo,
  textoBotonPendientes,
  transferencias,
  fechaHoy,
  onNueva,
}: {
  titulo: string;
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
    if (tipoBarra === 'atrasada') return 'bg-[#f43f5e] hover:bg-[#e11d48]';
    if (tipoBarra === 'hoy') return 'bg-[#2dd4bf] hover:bg-[#14b8a6]';
    return 'bg-[#cbd5e1] hover:bg-[#94a3b8]';
  };

  const colorCuadritoTooltip = (tipoBarra: BarraTemporal['tipo']) => {
    if (tipoBarra === 'atrasada') return 'bg-[#f43f5e]';
    if (tipoBarra === 'hoy') return 'bg-[#2dd4bf]';
    return 'bg-[#cbd5e1]';
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xs p-4 flex flex-col justify-between min-h-[235px] shadow-2xs relative">
      <div>
        <div className="flex justify-between items-start">
          <button
            onClick={() => router.push(`/operaciones?tipo=${tipo}`)}
            className="text-[#017E84] font-semibold text-base hover:underline"
          >
            {titulo}
          </button>
          <button
            onClick={() => onNueva(tipo)}
            className="text-xs text-slate-400 hover:text-slate-700 font-medium px-1"
            title="Crear nueva orden"
          >
            + Nueva
          </button>
        </div>

        <div className="mt-3 flex items-start justify-between gap-4">
          <button
            onClick={() =>
              router.push(
                stats.pendientesCount > 0
                  ? `/operaciones?tipo=${tipo}&filtro=pendientes`
                  : `/operaciones?tipo=${tipo}`
              )
            }
            className="bg-[#714B67] hover:bg-[#5d3d54] text-white text-xs font-semibold px-3.5 py-1.5 rounded-xs shadow-2xs transition"
          >
            {stats.pendientesCount > 0
              ? `${stats.pendientesCount} ${textoBotonPendientes}`
              : 'Abrir'}
          </button>

          <div className="text-xs space-y-1 min-w-[130px]">
            {stats.conDemora > 0 && (
              <button
                onClick={() => router.push(`/operaciones?tipo=${tipo}&filtro=demora`)}
                className="w-full flex justify-between items-center text-red-600 hover:underline font-medium"
              >
                <span>Con demora</span>
                <span className="font-bold">{stats.conDemora}</span>
              </button>
            )}

            {stats.enEspera > 0 && (
              <button
                onClick={() => router.push(`/operaciones?tipo=${tipo}&filtro=espera`)}
                className="w-full flex justify-between items-center text-[#017E84] hover:underline"
              >
                <span>En espera</span>
                <span className="font-semibold">{stats.enEspera}</span>
              </button>
            )}

            <button
              onClick={() => router.push(`/operaciones?tipo=${tipo}`)}
              className="w-full flex justify-between items-center text-[#017E84] hover:underline"
            >
              <span>Operaciones</span>
              <span className="font-semibold">{transferencias.length}</span>
            </button>
          </div>
        </div>
      </div>

      <div className="mt-6 h-28 flex items-end justify-around gap-4 px-4 pt-4 border-b border-slate-100">
        {stats.barras.length === 0 ? (
          <div className="w-full flex items-end justify-between gap-3 h-16 px-2 opacity-40">
            {[20, 35, 15, 25].map((h, i) => (
              <div key={i} style={{ height: `${h}%` }} className="flex-1 bg-slate-200 rounded-t-[1px]" />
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
                className="relative flex-1 max-w-[68px] h-full flex items-end justify-center cursor-pointer group"
              >
                {hoverIdx === idx && (
                  <div className="absolute -top-11 left-1/2 -translate-x-1/2 bg-[#1e293b] text-white text-[11px] rounded-xs px-2.5 py-1.5 shadow-lg z-20 whitespace-nowrap pointer-events-none">
                    <div className="font-bold">{barra.etiqueta}</div>
                    <div className="flex items-center gap-1.5 mt-0.5 text-slate-200">
                      <span
                        className={`inline-block w-2.5 h-2.5 border border-white/40 ${colorCuadritoTooltip(
                          barra.tipo
                        )}`}
                      />
                      <span>Traslados: {barra.cantidad}</span>
                    </div>
                  </div>
                )}

                <div
                  style={{ height: `${alturaPct}%` }}
                  className={`w-full rounded-t-[2px] transition-all duration-200 ${colorBarra(
                    barra.tipo
                  )}`}
                />
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export default function ResumenInventarioPage() {
  const router = useRouter();
  const [transferencias, setTransferencias] = useState<Transferencia[]>([]);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [userEmail, setUserEmail] = useState<string>('');
  const [fechaHoy, setFechaHoy] = useState<Date | null>(null);

  useEffect(() => {
    // Se evalúa únicamente en el cliente para cumplir con el prerender de Next.js 16
    setFechaHoy(new Date());

    inventarioService.obtenerSesionYPerfil().then(({ user, perfil }) => {
      setPerfil(perfil);
      setUserEmail(perfil?.email || user?.email || '');
    });
    inventarioService.listarTransferencias().then(setTransferencias);
  }, []);

  const recepciones = transferencias.filter((t) => t.tipo === 'ENTRADA');
  const entregas = transferencias.filter((t) => t.tipo === 'SALIDA');

  const handleNueva = async (tipo: 'ENTRADA' | 'SALIDA') => {
    const email = perfil?.email || userEmail;
    if (!email) return;
    const { data } = await inventarioService.crearTransferencia(
      tipo,
      email,
      perfil?.nombre || email
    );
    if (data) router.push(`/operaciones/${data.id}`);
  };

  return (
    <div className="min-h-screen bg-[#f9fafb]">
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex items-center justify-between">
        <h2 className="text-base font-medium text-slate-800">Resumen de inventario ⚙</h2>
        <span className="text-xs text-slate-500">1-2 / 2</span>
      </div>

      <main className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <TarjetaOperacion
          titulo="Recepciones"
          tipo="ENTRADA"
          textoBotonPendientes="Por recibir"
          transferencias={recepciones}
          fechaHoy={fechaHoy}
          onNueva={handleNueva}
        />

        <TarjetaOperacion
          titulo="Órdenes de entrega"
          tipo="SALIDA"
          textoBotonPendientes="Por entregar"
          transferencias={entregas}
          fechaHoy={fechaHoy}
          onNueva={handleNueva}
        />
      </main>
    </div>
  );
}