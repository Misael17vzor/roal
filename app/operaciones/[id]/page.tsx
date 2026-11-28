'use client';

import { useEffect, useState, use, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { inventarioService } from '../../../services/stockService';
import {
  LineaTransferencia,
  MensajeChatter,
  Perfil,
  Producto,
  Transferencia,
} from '../../../types/stock';

function PadFirma({
  titulo,
  nombre,
  onNombreChange,
  onNombreBlur,
  firmaGuardada,
  onGuardarFirma,
  disabled,
}: {
  titulo: string;
  nombre: string;
  onNombreChange: (val: string) => void;
  onNombreBlur: () => void;
  firmaGuardada: string;
  onGuardarFirma: (dataUrl: string) => void;
  disabled: boolean;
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
      const img = new Image();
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
    <div className="border border-slate-300 rounded-xs p-3 bg-slate-50/70 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold uppercase tracking-wide text-slate-700">
          {titulo}
        </span>
        {!disabled && (
          <button
            type="button"
            onClick={limpiar}
            className="text-[11px] text-[#017E84] hover:underline font-medium"
          >
            Limpiar firma
          </button>
        )}
      </div>

      <canvas
        ref={canvasRef}
        width={340}
        height={110}
        onMouseDown={iniciarTrazo}
        onMouseMove={moverTrazo}
        onMouseUp={terminarTrazo}
        onMouseLeave={terminarTrazo}
        onTouchStart={iniciarTrazo}
        onTouchMove={moverTrazo}
        onTouchEnd={terminarTrazo}
        className={`w-full h-28 bg-white border border-dashed border-slate-300 rounded-xs touch-none ${
          disabled ? 'cursor-default opacity-90' : 'cursor-crosshair'
        }`}
      />

      <input
        type="text"
        disabled={disabled}
        placeholder="Escribe el nombre de quien firma..."
        value={nombre}
        onChange={(e) => onNombreChange(e.target.value)}
        onBlur={onNombreBlur}
        className="w-full border-b border-slate-300 bg-transparent py-1 text-xs text-slate-800 focus:border-[#017E84] focus:outline-none"
      />
    </div>
  );
}

export default function FichaTransferenciaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const transferenciaId = Number(id);
  const router = useRouter();

  const [cargando, setCargando] = useState(true);
  const [validando, setValidando] = useState(false);
  const [errorCarga, setErrorCarga] = useState('');
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [transferencia, setTransferencia] = useState<Transferencia | null>(null);
  const [lineas, setLineas] = useState<LineaTransferencia[]>([]);
  const [cantidadesEditables, setCantidadesEditables] = useState<Record<number, string>>({});
  const [mensajes, setMensajes] = useState<MensajeChatter[]>([]);
  const [productos, setProductos] = useState<Producto[]>([]);

  const [cabecera, setCabecera] = useState({
    contacto: '',
    fecha_programada: '',
    documento_origen: '',
    nota: '',
    firma_entrega_nombre: '',
    firma_entrega_data: '',
    firma_recibe_nombre: '',
    firma_recibe_data: '',
  });

  const [tab, setTab] = useState<'operaciones' | 'adicional' | 'nota'>('operaciones');
  const [agregandoLinea, setAgregandoLinea] = useState(false);
  const [nuevaLinea, setNuevaLinea] = useState({
    producto_id: '',
    demanda: '1',
  });

  const [modoChatter, setModoChatter] = useState<'ninguno' | 'mensaje' | 'nota'>('ninguno');
  const [textoChatter, setTextoChatter] = useState('');

  const cargarFicha = async () => {
    try {
      setCargando(true);
      setErrorCarga('');
      const [{ perfil }, datos, prods] = await Promise.all([
        inventarioService.obtenerSesionYPerfil(),
        inventarioService.obtenerTransferenciaPorId(transferenciaId),
        inventarioService.listarProductos(),
      ]);

      setPerfil(perfil);
      setProductos(prods);
      setLineas(datos.lineas);

      const mapaCantidades: Record<number, string> = {};
      datos.lineas.forEach((l) => {
        const val =
          l.cantidad_real !== null && l.cantidad_real !== undefined
            ? l.cantidad_real
            : l.demanda;
        mapaCantidades[l.id] = String(val);
      });
      setCantidadesEditables(mapaCantidades);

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
          firma_entrega_nombre: datos.transferencia.firma_entrega_nombre || '',
          firma_entrega_data: datos.transferencia.firma_entrega_data || '',
          firma_recibe_nombre: datos.transferencia.firma_recibe_nombre || '',
          firma_recibe_data: datos.transferencia.firma_recibe_data || '',
        });
      } else {
        setErrorCarga('No se encontró el documento solicitado.');
      }
    } catch (err) {
      console.error(err);
      setErrorCarga('Error al conectar con la base de datos.');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    if (!Number.isNaN(transferenciaId) && transferenciaId > 0) {
      cargarFicha();
    } else {
      setCargando(false);
      setErrorCarga('ID de transferencia inválido.');
    }
  }, [transferenciaId]);

  const guardarCabecera = async (overrides?: Partial<typeof cabecera>) => {
    if (!transferencia || transferencia.estado === 'Hecho' || transferencia.estado === 'Cancelado') {
      return;
    }
    const datosActuales = { ...cabecera, ...overrides };
    await inventarioService.actualizarTransferencia(transferencia.id, {
      contacto: datosActuales.contacto,
      fecha_programada: datosActuales.fecha_programada
        ? new Date(datosActuales.fecha_programada).toISOString()
        : new Date().toISOString(),
      documento_origen: datosActuales.documento_origen,
      nota: datosActuales.nota,
      firma_entrega_nombre: datosActuales.firma_entrega_nombre,
      firma_entrega_data: datosActuales.firma_entrega_data,
      firma_recibe_nombre: datosActuales.firma_recibe_nombre,
      firma_recibe_data: datosActuales.firma_recibe_data,
    });
  };

  const handleAgregarLinea = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferencia || !nuevaLinea.producto_id) return;

    const demandaNum = parseFloat(nuevaLinea.demanda) || 1;

    const { error } = await inventarioService.agregarLinea(
      transferencia.id,
      Number(nuevaLinea.producto_id),
      demandaNum,
      demandaNum
    );

    if (error) {
      alert('Error al agregar producto: ' + error.message);
      return;
    }

    setNuevaLinea({ producto_id: '', demanda: '1' });
    setAgregandoLinea(false);
    await cargarFicha();
  };

  const guardarCantidadLineaEnBD = async (lineaId: number) => {
    const texto = cantidadesEditables[lineaId] ?? '0';
    const num = parseFloat(texto);
    const valorFinal = Number.isNaN(num) || num < 0 ? 0 : num;

    setCantidadesEditables((prev) => ({ ...prev, [lineaId]: String(valorFinal) }));
    setLineas((prev) =>
      prev.map((l) => (l.id === lineaId ? { ...l, cantidad_real: valorFinal } : l))
    );

    await inventarioService.actualizarCantidadLinea(lineaId, valorFinal);
  };

  const handleEliminarLinea = async (lineaId: number) => {
    await inventarioService.eliminarLinea(lineaId);
    await cargarFicha();
  };

  const cambiarEstado = async (nuevoEstado: 'Disponible' | 'Hecho' | 'Cancelado') => {
    if (!transferencia || validando) return;

    try {
      setValidando(true);

      // 1. De Borrador a Disponible
      if (nuevoEstado === 'Disponible') {
        if (lineas.length === 0) {
          alert('Agrega al menos un producto antes de marcar como por realizar.');
          return;
        }

        for (const linea of lineas) {
          const cantInicial =
            linea.cantidad_real !== null && linea.cantidad_real !== undefined && linea.cantidad_real > 0
              ? linea.cantidad_real
              : linea.demanda;
          await inventarioService.actualizarCantidadLinea(linea.id, Number(cantInicial));
        }
      }

      // 2. De Disponible a Hecho (Validar y mover stock desde código)
      if (nuevoEstado === 'Hecho') {
        if (transferencia.estado === 'Hecho') return;

        if (lineas.length === 0) {
          alert('Debes agregar al menos una línea de producto antes de Validar.');
          return;
        }

        if (
          !cabecera.firma_entrega_data ||
          !cabecera.firma_entrega_nombre.trim() ||
          !cabecera.firma_recibe_data ||
          !cabecera.firma_recibe_nombre.trim()
        ) {
          alert(
            'No se puede validar ni mover inventario sin las firmas y nombres de quien entrega y quien recibe.'
          );
          return;
        }

        const movimientosParaAplicar: { producto_id: number; cantidad: number }[] = [];

        for (const linea of lineas) {
          const texto = cantidadesEditables[linea.id] ?? String(linea.demanda);
          const val = parseFloat(texto);
          const cantidadRealFinal = Number.isNaN(val) || val < 0 ? 0 : val;

          await inventarioService.actualizarCantidadLinea(linea.id, cantidadRealFinal);
          movimientosParaAplicar.push({
            producto_id: linea.producto_id,
            cantidad: cantidadRealFinal,
          });
        }

        // Ejecutar la aritmética de stock en TypeScript
        const { error: errorStock } = await inventarioService.aplicarMovimientoStock(
          transferencia.tipo,
          movimientosParaAplicar
        );

        if (errorStock) {
          alert(errorStock.message);
          return;
        }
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
    } finally {
      setValidando(false);
    }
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
    if (!transferencia) return;
    const { user, perfil: perfilActual } = await inventarioService.obtenerSesionYPerfil();
    const email = perfilActual?.email || user?.email;
    if (!email) return;

    const { data } = await inventarioService.crearTransferencia(
      transferencia.tipo,
      email,
      perfilActual?.nombre || email
    );
    if (data) router.push(`/operaciones/${data.id}`);
  };

  if (cargando) {
    return <div className="p-6 text-xs text-slate-500">Cargando documento...</div>;
  }

  if (errorCarga || !transferencia) {
    return (
      <div className="p-6 text-xs space-y-2">
        <p className="text-red-600 font-medium">{errorCarga || 'Documento no disponible.'}</p>
        <button onClick={() => router.push('/operaciones')} className="text-[#017E84] underline">
          Volver a operaciones
        </button>
      </div>
    );
  }

  const esBorrador = transferencia.estado === 'Borrador';
  const esDisponible = transferencia.estado === 'Disponible';
  const esSoloLectura = transferencia.estado === 'Hecho' || transferencia.estado === 'Cancelado';

  const mostrarCantidadRealYFirmas =
    transferencia.estado === 'Disponible' || transferencia.estado === 'Hecho';

  const firmasCompletas =
    Boolean(cabecera.firma_entrega_data) &&
    Boolean(cabecera.firma_entrega_nombre.trim()) &&
    Boolean(cabecera.firma_recibe_data) &&
    Boolean(cabecera.firma_recibe_nombre.trim());

  return (
    <div className="min-h-screen bg-[#f9fafb] text-[#374151] flex flex-col">
      {/* Sub-barra superior */}
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs print:hidden">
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
            <div className="font-semibold text-slate-800 text-sm">{transferencia.folio}</div>
          </div>
        </div>

        <button
          onClick={() => window.print()}
          className="border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 rounded-xs text-xs font-medium"
        >
          🖨 Imprimir documento
        </button>
      </div>

      {/* Barra de Botones de Acción y Pipeline */}
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-2">
          {esBorrador && (
            <button
              disabled={validando}
              onClick={() => cambiarEstado('Disponible')}
              className="bg-[#714B67] hover:bg-[#5d3d54] text-white text-xs font-semibold px-3 py-1.5 rounded-xs"
            >
              Marcar como por realizar
            </button>
          )}

          {esDisponible && (
            <button
              type="button"
              disabled={!firmasCompletas || validando}
              onClick={() => cambiarEstado('Hecho')}
              title={
                firmasCompletas
                  ? 'Validar y afectar inventario'
                  : 'Debes capturar ambas firmas y nombres para poder validar'
              }
              className={`text-xs font-semibold px-3 py-1.5 rounded-xs transition ${
                firmasCompletas && !validando
                  ? 'bg-[#714B67] hover:bg-[#5d3d54] text-white cursor-pointer'
                  : 'bg-slate-200 text-slate-400 cursor-not-allowed'
              }`}
            >
              {validando ? 'Validando...' : 'Validar'}
            </button>
          )}

          {!esSoloLectura && (
            <button
              disabled={validando}
              onClick={() => cambiarEstado('Cancelado')}
              className="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium px-3 py-1.5 rounded-xs"
            >
              Cancelar
            </button>
          )}
        </div>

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

      {/* Cuerpo Principal */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-3">
        <div className="lg:col-span-2 p-4 print:col-span-3 print:p-0">
          <div className="bg-white border border-slate-200 rounded-xs shadow-2xs p-6 print:border-0 print:shadow-none">
            <div className="flex items-center justify-between mb-6">
              <div className="text-2xl font-semibold text-slate-800">{transferencia.folio}</div>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-xs bg-slate-100 text-slate-700">
                {transferencia.estado}
              </span>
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
                    onBlur={() => guardarCabecera()}
                    className="col-span-2 border-b border-slate-200 focus:border-[#017E84] focus:outline-none py-1 text-slate-700"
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
                  <label className="font-semibold text-slate-700">Fecha programada</label>
                  <input
                    type="datetime-local"
                    disabled={esSoloLectura}
                    value={cabecera.fecha_programada}
                    onChange={(e) =>
                      setCabecera({ ...cabecera, fecha_programada: e.target.value })
                    }
                    onBlur={() => guardarCabecera()}
                    className="col-span-2 text-amber-700 font-medium focus:outline-none py-1"
                  />
                </div>

                <div className="grid grid-cols-3 items-center">
                  <label className="font-semibold text-slate-700">Documento origen</label>
                  <input
                    type="text"
                    disabled={esSoloLectura}
                    placeholder="Por ejemplo, PO0032"
                    value={cabecera.documento_origen}
                    onChange={(e) =>
                      setCabecera({ ...cabecera, documento_origen: e.target.value })
                    }
                    onBlur={() => guardarCabecera()}
                    className="col-span-2 border-b border-slate-200 focus:border-[#017E84] focus:outline-none py-1 text-slate-700"
                  />
                </div>
              </div>
            </div>

            {/* Pestañas */}
            <div className="border-b border-slate-200 flex text-xs print:hidden">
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
                      {mostrarCantidadRealYFirmas && (
                        <th className="py-2.5 px-2 text-right text-[#017E84]">
                          {transferencia.tipo === 'ENTRADA'
                            ? 'Cantidad recibida'
                            : 'Cantidad entregada'}
                        </th>
                      )}
                      <th className="py-2.5 px-2 text-right">Unidad</th>
                      {esBorrador && <th className="py-2.5 px-2 w-10 print:hidden"></th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {lineas.map((l) => {
                      const valorInput =
                        cantidadesEditables[l.id] ?? String(l.cantidad_real ?? l.demanda);
                      const numActual = parseFloat(valorInput) || 0;
                      const hayDiferencia = numActual !== Number(l.demanda);

                      return (
                        <tr key={l.id} className="hover:bg-slate-50">
                          <td className="py-2 px-2 font-medium text-slate-800">
                            [{l.productos?.codigo_barras}] {l.productos?.nombre}
                          </td>
                          <td className="py-2 px-2 text-right text-slate-600 font-medium">
                            {Number(l.demanda).toFixed(2)}
                          </td>

                          {mostrarCantidadRealYFirmas && (
                            <td className="py-2 px-2 text-right">
                              {esSoloLectura ? (
                                <span
                                  className={`font-semibold ${
                                    hayDiferencia ? 'text-amber-700' : 'text-slate-800'
                                  }`}
                                >
                                  {numActual.toFixed(2)}
                                </span>
                              ) : (
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={valorInput}
                                  onChange={(e) =>
                                    setCantidadesEditables((prev) => ({
                                      ...prev,
                                      [l.id]: e.target.value,
                                    }))
                                  }
                                  onBlur={() => guardarCantidadLineaEnBD(l.id)}
                                  className={`w-24 border rounded-xs px-2 py-1 text-right font-semibold focus:outline-none focus:border-[#017E84] ${
                                    hayDiferencia
                                      ? 'border-amber-400 bg-amber-50 text-amber-800'
                                      : 'border-slate-300 bg-white text-slate-800'
                                  }`}
                                />
                              )}
                            </td>
                          )}

                          <td className="py-2 px-2 text-right text-slate-500">
                            {l.productos?.unidad_medida}
                          </td>

                          {esBorrador && (
                            <td className="py-2 px-2 text-right print:hidden">
                              <button
                                onClick={() => handleEliminarLinea(l.id)}
                                className="text-slate-400 hover:text-red-600"
                              >
                                🗑
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}

                    {agregandoLinea && esBorrador && (
                      <tr className="bg-teal-50/40 print:hidden">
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
                              setNuevaLinea({
                                ...nuevaLinea,
                                demanda: e.target.value,
                              })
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

                    {esBorrador && !agregandoLinea && (
                      <tr className="print:hidden">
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
                  onBlur={() => guardarCabecera()}
                  className="w-full border border-slate-200 rounded-xs p-2 text-xs"
                />
              </div>
            )}

            {/* BLOQUE DE FIRMAS */}
            {mostrarCantidadRealYFirmas && (
              <div className="mt-8 pt-5 border-t border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h3 className="text-xs font-bold text-slate-700">
                    Conformidad y Firmas del Documento
                  </h3>
                  {esDisponible && !firmasCompletas && (
                    <span className="text-[11px] bg-amber-50 border border-amber-200 text-amber-800 px-2 py-0.5 rounded-xs font-medium">
                      Dibuja ambas firmas y escribe los nombres para habilitar el botón Validar
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <PadFirma
                    titulo={
                      transferencia.tipo === 'ENTRADA'
                        ? 'Entrega (Proveedor / Transportista)'
                        : 'Entrega (Almacén)'
                    }
                    nombre={cabecera.firma_entrega_nombre}
                    onNombreChange={(val) =>
                      setCabecera((prev) => ({ ...prev, firma_entrega_nombre: val }))
                    }
                    onNombreBlur={() => guardarCabecera()}
                    firmaGuardada={cabecera.firma_entrega_data}
                    onGuardarFirma={(dataUrl) => {
                      setCabecera((prev) => ({ ...prev, firma_entrega_data: dataUrl }));
                      guardarCabecera({ firma_entrega_data: dataUrl });
                    }}
                    disabled={esSoloLectura}
                  />

                  <PadFirma
                    titulo={
                      transferencia.tipo === 'ENTRADA'
                        ? 'Recibe (Almacén)'
                        : 'Recibe (Cliente / Destinatario)'
                    }
                    nombre={cabecera.firma_recibe_nombre}
                    onNombreChange={(val) =>
                      setCabecera((prev) => ({ ...prev, firma_recibe_nombre: val }))
                    }
                    onNombreBlur={() => guardarCabecera()}
                    firmaGuardada={cabecera.firma_recibe_data}
                    onGuardarFirma={(dataUrl) => {
                      setCabecera((prev) => ({ ...prev, firma_recibe_data: dataUrl }));
                      guardarCabecera({ firma_recibe_data: dataUrl });
                    }}
                    disabled={esSoloLectura}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* CHATTER LATERAL */}
        <div className="border-t lg:border-t-0 lg:border-l border-slate-200 bg-[#f9fafb] p-4 flex flex-col print:hidden">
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