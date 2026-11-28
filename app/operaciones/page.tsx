'use client';

import { useEffect, useState, use } from 'react';
import { useRouter } from 'next/navigation';
import { inventarioService } from '../../services/stockService';
import {
  LineaTransferencia,
  MensajeChatter,
  Perfil,
  Producto,
  Transferencia,
} from '../../types/stock';

export default function FichaTransferenciaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const transferenciaId = Number(id);
  const router = useRouter();

  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [transferencia, setTransferencia] = useState<Transferencia | null>(null);
  const [lineas, setLineas] = useState<LineaTransferencia[]>([]);
  const [mensajes, setMensajes] = useState<MensajeChatter[]>([]);
  const [productos, setProductos] = useState<Producto[]>([]);

  // Campos editables de la cabecera
  const [cabecera, setCabecera] = useState({
    contacto: '',
    fecha_programada: '',
    documento_origen: '',
    nota: '',
  });

  // Pestañas del documento
  const [tab, setTab] = useState<'operaciones' | 'adicional' | 'nota'>('operaciones');

  // Agregar línea
  const [agregandoLinea, setAgregandoLinea] = useState(false);
  const [nuevaLinea, setNuevaLinea] = useState({ producto_id: '', demanda: '1' });

  // Chatter
  const [modoChatter, setModoChatter] = useState<'ninguno' | 'mensaje' | 'nota'>('ninguno');
  const [textoChatter, setTextoChatter] = useState('');

  const cargarFicha = async () => {
    const [{ perfil }, datos, prods] = await Promise.all([
      inventarioService.obtenerSesionYPerfil(),
      inventarioService.obtenerTransferenciaPorId(transferenciaId),
      inventarioService.listarProductos(),
    ]);

    setPerfil(perfil);
    setProductos(prods);
    setLineas(datos.lineas);
    setMensajes(datos.mensajes);

    if (datos.transferencia) {
      setTransferencia(datos.transferencia);
      setCabecera({
        contacto: datos.transferencia.contacto || '',
        fecha_programada: datos.transferencia.fecha_programada
          ? datos.transferencia.fecha_programada.slice(0, 16)
          : '',
        documento_origen: datos.transferencia.documento_origen || '',
        nota: datos.transferencia.nota || '',
      });
    }
  };

  useEffect(() => {
    if (transferenciaId) cargarFicha();
  }, [transferenciaId]);

  const guardarCabecera = async () => {
    if (!transferencia || transferencia.estado === 'Hecho') return;
    await inventarioService.actualizarTransferencia(transferencia.id, {
      contacto: cabecera.contacto,
      fecha_programada: cabecera.fecha_programada
        ? new Date(cabecera.fecha_programada).toISOString()
        : new Date().toISOString(),
      documento_origen: cabecera.documento_origen,
      nota: cabecera.nota,
    });
  };

  const handleAgregarLinea = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferencia || !nuevaLinea.producto_id) return;

    const { error } = await inventarioService.agregarLinea(
      transferencia.id,
      Number(nuevaLinea.producto_id),
      parseFloat(nuevaLinea.demanda) || 1
    );

    if (error) {
      alert('Error al agregar producto: ' + error.message);
      return;
    }

    setNuevaLinea({ producto_id: '', demanda: '1' });
    setAgregandoLinea(false);
    await cargarFicha();
  };

  const handleEliminarLinea = async (lineaId: number) => {
    await inventarioService.eliminarLinea(lineaId);
    await cargarFicha();
  };

  const cambiarEstado = async (nuevoEstado: 'Disponible' | 'Hecho' | 'Cancelado') => {
    if (!transferencia) return;

    if (nuevoEstado === 'Hecho' && lineas.length === 0) {
      alert('Debes agregar al menos una línea de producto antes de Validar.');
      return;
    }

    await guardarCabecera();
    const { error } = await inventarioService.actualizarTransferencia(transferencia.id, {
      estado: nuevoEstado,
    });

    if (error) {
      alert('Error al cambiar estado: ' + error.message);
      return;
    }

    await inventarioService.agregarMensaje(
      transferencia.id,
      perfil?.nombre || perfil?.email || 'Usuario',
      `Estado actualizado a ${nuevoEstado}`,
      true
    );

    await cargarFicha();
  };

  const handleEnviarChatter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferencia || !textoChatter.trim()) return;

    await inventarioService.agregarMensaje(
      transferencia.id,
      perfil?.nombre || perfil?.email || 'Usuario',
      textoChatter.trim(),
      modoChatter === 'nota'
    );

    setTextoChatter('');
    setModoChatter('ninguno');
    await cargarFicha();
  };

  const handleNuevaDesdeFicha = async () => {
    if (!transferencia || !perfil) return;
    const { data } = await inventarioService.crearTransferencia(
      transferencia.tipo,
      perfil.email,
      perfil.nombre || perfil.email
    );
    if (data) router.push(`/operaciones/${data.id}`);
  };

  if (!transferencia) {
    return <div className="p-6 text-xs text-slate-500">Cargando documento...</div>;
  }

  const esSoloLectura = transferencia.estado === 'Hecho' || transferencia.estado === 'Cancelado';

  return (
    <div className="min-h-screen bg-[#f9fafb] text-[#374151] flex flex-col">
      {/* Sub-barra superior (Nuevo / Breadcrumb / Botón Movimientos) */}
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-3">
          <button
            onClick={handleNuevaDesdeFicha}
            className="border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium px-2.5 py-1 rounded-xs"
          >
            Nuevo
          </button>
          <div>
            <div className="flex items-center gap-1">
              <button onClick={() => router.push('/')} className="text-[#017E84] hover:underline">
                Resumen de inventario
              </button>
              <span className="text-slate-400">/</span>
              <button
                onClick={() => router.push(`/operaciones?tipo=${transferencia.tipo}`)}
                className="text-[#017E84] hover:underline"
              >
                {transferencia.tipo === 'ENTRADA' ? 'Recepciones' : 'Órdenes de entrega'}
              </button>
            </div>
            <div className="font-semibold text-slate-800 text-sm flex items-center gap-1">
              {transferencia.folio} <span className="text-slate-400 text-xs">⚙</span>
            </div>
          </div>
        </div>

        <button
          onClick={() => setTab('operaciones')}
          className="border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 rounded-xs flex items-center gap-2 text-xs font-medium shadow-2xs"
        >
          <span className="text-[#714B67]">☰</span>
          <span>Movimientos ({lineas.length})</span>
        </button>

        <div className="text-slate-500">1 / 1</div>
      </div>

      {/* Barra de Botones de Acción y Pipeline de Estados */}
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {transferencia.estado === 'Borrador' && (
            <button
              onClick={() => cambiarEstado('Disponible')}
              className="bg-[#714B67] hover:bg-[#5d3d54] text-white text-xs font-semibold px-3 py-1.5 rounded-xs"
            >
              Marcar como por realizar
            </button>
          )}

          {!esSoloLectura && (
            <>
              <button
                onClick={() => cambiarEstado('Hecho')}
                className={`text-xs font-semibold px-3 py-1.5 rounded-xs ${
                  transferencia.estado === 'Disponible'
                    ? 'bg-[#714B67] hover:bg-[#5d3d54] text-white'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                Validar
              </button>
              <button
                onClick={() => cambiarEstado('Cancelado')}
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium px-3 py-1.5 rounded-xs"
              >
                Cancelar
              </button>
            </>
          )}
        </div>

        {/* Pipeline Borrador -> Disponible -> Hecho */}
        <div className="flex items-center text-xs border border-slate-300 rounded-xs overflow-hidden bg-slate-50">
          {(['Borrador', 'Disponible', 'Hecho'] as const).map((est, idx) => {
            const activo = transferencia.estado === est;
            return (
              <div
                key={est}
                className={`px-3 py-1 font-medium ${idx > 0 ? 'border-l border-slate-300' : ''} ${
                  activo
                    ? 'bg-white text-[#017E84] font-bold border-b-2 border-b-[#017E84]'
                    : 'text-slate-400'
                }`}
              >
                {est}
              </div>
            );
          })}
        </div>
      </div>

      {/* Cuerpo Principal: Hoja Blanca (Izquierda) + Chatter (Derecha) */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-3">
        {/* HOJA DEL DOCUMENTO */}
        <div className="lg:col-span-2 p-4">
          <div className="bg-white border border-slate-200 rounded-xs shadow-2xs p-6">
            <div className="flex items-center gap-2 text-2xl font-semibold text-slate-800 mb-6">
              <span className="text-slate-400 text-xl">☆</span>
              <span>{transferencia.folio}</span>
            </div>

            <div className="grid md:grid-cols-2 gap-x-10 gap-y-3 text-xs mb-6">
              <div className="space-y-3">
                <div className="grid grid-cols-3 items-center">
                  <label className="font-semibold text-slate-700">
                    {transferencia.tipo === 'ENTRADA' ? 'Recibir de' : 'Entregar a'}
                  </label>
                  <input
                    type="text"
                    disabled={esSoloLectura}
                    placeholder="Por ejemplo, Lumber Inc"
                    value={cabecera.contacto}
                    onChange={(e) => setCabecera({ ...cabecera, contacto: e.target.value })}
                    onBlur={guardarCabecera}
                    className="col-span-2 border-b border-transparent hover:border-slate-300 focus:border-[#017E84] focus:outline-none py-1 text-slate-700"
                  />
                </div>

                <div className="grid grid-cols-3 items-center">
                  <label className="font-semibold text-slate-700">Tipo de operación</label>
                  <div className="col-span-2 text-slate-600 py-1">
                    {transferencia.tipo === 'ENTRADA'
                      ? 'My Company: Recepciones'
                      : 'My Company: Órdenes de entrega'}
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div className="grid grid-cols-3 items-center">
                  <label className="font-semibold text-slate-700">
                    Fecha programada <span className="text-[#017E84]">?</span>
                  </label>
                  <input
                    type="datetime-local"
                    disabled={esSoloLectura}
                    value={cabecera.fecha_programada}
                    onChange={(e) =>
                      setCabecera({ ...cabecera, fecha_programada: e.target.value })
                    }
                    onBlur={guardarCabecera}
                    className="col-span-2 text-amber-700 font-medium focus:outline-none py-1"
                  />
                </div>

                <div className="grid grid-cols-3 items-center">
                  <label className="font-semibold text-slate-700">
                    Documento origen <span className="text-[#017E84]">?</span>
                  </label>
                  <input
                    type="text"
                    disabled={esSoloLectura}
                    placeholder="Por ejemplo, PO0032"
                    value={cabecera.documento_origen}
                    onChange={(e) =>
                      setCabecera({ ...cabecera, documento_origen: e.target.value })
                    }
                    onBlur={guardarCabecera}
                    className="col-span-2 border-b border-transparent hover:border-slate-300 focus:border-[#017E84] focus:outline-none py-1 text-slate-700"
                  />
                </div>
              </div>
            </div>

            {/* Pestañas */}
            <div className="border-b border-slate-200 flex text-xs">
              {(
                [
                  { id: 'operaciones', label: 'Operaciones' },
                  { id: 'adicional', label: 'Información adicional' },
                  { id: 'nota', label: 'Nota' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`px-4 py-2 border-t border-x rounded-t-xs -mb-px ${
                    tab === t.id
                      ? 'bg-white border-slate-200 border-b-white font-semibold text-slate-800'
                      : 'bg-slate-50 border-transparent text-slate-600'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {tab === 'operaciones' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-700 font-semibold">
                      <th className="py-2.5 px-2">Producto</th>
                      <th className="py-2.5 px-2 text-right">Demanda</th>
                      <th className="py-2.5 px-2 text-right">Unidad</th>
                      {!esSoloLectura && <th className="py-2.5 px-2 w-10"></th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {lineas.map((l) => (
                      <tr key={l.id} className="hover:bg-slate-50">
                        <td className="py-2 px-2 font-medium text-slate-800">
                          [{l.productos?.codigo_barras}] {l.productos?.nombre}
                        </td>
                        <td className="py-2 px-2 text-right font-semibold">{l.demanda}</td>
                        <td className="py-2 px-2 text-right text-slate-500">
                          {l.productos?.unidad_medida}
                        </td>
                        {!esSoloLectura && (
                          <td className="py-2 px-2 text-right">
                            <button
                              onClick={() => handleEliminarLinea(l.id)}
                              className="text-slate-400 hover:text-red-600"
                            >
                              🗑
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}

                    {agregandoLinea && !esSoloLectura && (
                      <tr className="bg-teal-50/40">
                        <td className="py-2 px-2">
                          <select
                            autoFocus
                            value={nuevaLinea.producto_id}
                            onChange={(e) =>
                              setNuevaLinea({ ...nuevaLinea, producto_id: e.target.value })
                            }
                            className="w-full border border-slate-300 rounded-xs px-2 py-1 text-xs bg-white"
                          >
                            <option value="">Seleccionar producto...</option>
                            {productos.map((p) => (
                              <option key={p.id} value={p.id}>
                                [{p.codigo_barras}] {p.nombre} (Stock: {p.stock_actual}{' '}
                                {p.unidad_medida})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 px-2 text-right">
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            value={nuevaLinea.demanda}
                            onChange={(e) =>
                              setNuevaLinea({ ...nuevaLinea, demanda: e.target.value })
                            }
                            className="w-24 border border-slate-300 rounded-xs px-2 py-1 text-right text-xs bg-white"
                          />
                        </td>
                        <td colSpan={2} className="py-2 px-2 text-right space-x-1">
                          <button
                            onClick={handleAgregarLinea}
                            className="bg-[#714B67] text-white px-2.5 py-1 rounded-xs font-medium"
                          >
                            Guardar
                          </button>
                          <button
                            onClick={() => setAgregandoLinea(false)}
                            className="text-slate-500 px-1.5 py-1"
                          >
                            ✕
                          </button>
                        </td>
                      </tr>
                    )}

                    {!esSoloLectura && !agregandoLinea && (
                      <tr>
                        <td colSpan={4} className="py-2.5 px-2">
                          <button
                            type="button"
                            onClick={() => setAgregandoLinea(true)}
                            className="text-[#017E84] hover:underline font-medium"
                          >
                            Agregar una línea
                          </button>
                        </td>
                      </tr>
                    )}

                    {Array.from({ length: Math.max(0, 4 - lineas.length) }).map((_, idx) => (
                      <tr key={`empty-${idx}`}>
                        <td colSpan={4} className="py-3.5"></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'adicional' && (
              <div className="p-4 text-xs space-y-2 text-slate-600">
                <div>
                  <strong>Responsable:</strong> {transferencia.usuario_email}
                </div>
                <div>
                  <strong>Creado el:</strong>{' '}
                  {new Date(transferencia.created_at).toLocaleString('es-MX')}
                </div>
              </div>
            )}

            {tab === 'nota' && (
              <div className="p-3">
                <textarea
                  rows={4}
                  disabled={esSoloLectura}
                  placeholder="Agregar nota interna o condiciones..."
                  value={cabecera.nota}
                  onChange={(e) => setCabecera({ ...cabecera, nota: e.target.value })}
                  onBlur={guardarCabecera}
                  className="w-full border border-slate-200 rounded-xs p-2 text-xs"
                />
              </div>
            )}
          </div>
        </div>

        {/* CHATTER LATERAL DERECHO */}
        <div className="border-t lg:border-t-0 lg:border-l border-slate-200 bg-[#f9fafb] p-4 flex flex-col">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <div className="flex gap-1.5">
              <button
                onClick={() => setModoChatter(modoChatter === 'mensaje' ? 'ninguno' : 'mensaje')}
                className="bg-[#714B67] hover:bg-[#5d3d54] text-white text-xs font-medium px-3 py-1.5 rounded-xs"
              >
                Enviar mensaje
              </button>
              <button
                onClick={() => setModoChatter(modoChatter === 'nota' ? 'ninguno' : 'nota')}
                className="bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-medium px-3 py-1.5 rounded-xs"
              >
                Registrar una nota
              </button>
            </div>
            <span className="text-xs font-semibold text-[#017E84]">Siguiendo</span>
          </div>

          {modoChatter !== 'ninguno' && (
            <form onSubmit={handleEnviarChatter} className="mt-3 space-y-2">
              <textarea
                rows={2}
                autoFocus
                placeholder={
                  modoChatter === 'nota' ? 'Escribir nota interna...' : 'Enviar mensaje...'
                }
                value={textoChatter}
                onChange={(e) => setTextoChatter(e.target.value)}
                className={`w-full border rounded-xs p-2 text-xs ${
                  modoChatter === 'nota' ? 'bg-amber-50 border-amber-200' : 'bg-white'
                }`}
              />
              <button
                type="submit"
                className="bg-[#714B67] text-white text-xs px-3 py-1 rounded-xs font-medium"
              >
                {modoChatter === 'nota' ? 'Registrar' : 'Enviar'}
              </button>
            </form>
          )}

          <div className="mt-4 space-y-4 overflow-y-auto">
            <div className="relative flex py-1 items-center">
              <div className="grow border-t border-slate-200"></div>
              <span className="shrink mx-3 text-[11px] text-slate-400">Hoy</span>
              <div className="grow border-t border-slate-200"></div>
            </div>

            {mensajes.map((m) => (
              <div key={m.id} className="flex items-start gap-2.5 text-xs">
                <div className="w-7 h-7 rounded-xs bg-[#8e8d40] text-white font-bold flex items-center justify-center shrink-0 uppercase">
                  {m.autor[0]}
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-800">{m.autor}</span>
                    <span className="text-[11px] text-slate-400">
                      {new Date(m.created_at).toLocaleTimeString('es-MX', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <div
                    className={`mt-0.5 text-slate-700 ${
                      m.es_nota_interna
                        ? 'bg-amber-50/80 p-1.5 rounded-xs border border-amber-100'
                        : ''
                    }`}
                  >
                    {m.mensaje}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}