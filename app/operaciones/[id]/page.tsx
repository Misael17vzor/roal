'use client';

import { useEffect, useState, use, useRef, Suspense } from 'react';
import { useRouter } from 'next/navigation';
import {
  finalizarCargaGlobal,
  guardarCache,
  iniciarCargaGlobal,
  invalidarCache,
  obtenerCache,
} from '../../../lib/cache';
import { SkeletonFilasTabla, SkeletonListaCompacta } from '../../../components/SkeletonTabla';
import { inventarioService } from '../../../services/stockService';
import { notificarStaffPorWhatsApp } from '../../../lib/whatsapp';
import {
  LineaTransferencia,
  MensajeChatter,
  Perfil,
  Producto,
  Transferencia,
} from '../../../types/stock';

interface CacheOperacionDetalle {
  transferencia: Transferencia;
  lineas: LineaTransferencia[];
  mensajes: MensajeChatter[];
}

function construirMapasLineas(
  lineas: LineaTransferencia[],
  transferencia: Transferencia | null
) {
  const demandas: Record<number, string> = {};
  const cantidades: Record<number, string> = {};
  const costos: Record<number, string> = {};
  const precios: Record<number, string> = {};

  lineas.forEach((l) => {
    demandas[l.id] = String(l.demanda ?? 0);
    const valReal =
      l.cantidad_real !== null && l.cantidad_real !== undefined ? l.cantidad_real : l.demanda;
    cantidades[l.id] = String(valReal);

    const costoInicial =
      l.costo_unitario !== null && l.costo_unitario !== undefined && Number(l.costo_unitario) > 0
        ? l.costo_unitario
        : l.productos?.costo ?? 0;
    costos[l.id] = String(costoInicial);

    const precioSegunTipo =
      transferencia?.tipo_cliente === 'EXTERNO'
        ? l.productos?.precio_otros ?? 0
        : l.productos?.precio_est33 ?? 0;
    const precioInicial =
      l.precio_unitario !== null &&
      l.precio_unitario !== undefined &&
      Number(l.precio_unitario) > 0
        ? l.precio_unitario
        : precioSegunTipo;
    precios[l.id] = String(precioInicial);
  });

  return { demandas, cantidades, costos, precios };
}

function construirCabeceraInicial(t: Transferencia | null) {
  return {
    contacto: t?.contacto || '',
    fecha_programada: t?.fecha_programada ? t.fecha_programada.slice(0, 16) : '',
    documento_origen: t?.documento_origen || '',
    nota: t?.nota || '',
    firma_entrega_nombre: t?.firma_entrega_nombre || '',
    firma_entrega_data: t?.firma_entrega_data || '',
    firma_recibe_nombre: t?.firma_recibe_nombre || '',
    firma_recibe_data: t?.firma_recibe_data || '',
  };
}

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
    <div className="border border-neutral-200 rounded-2xl p-4 bg-[#F2F2F2]/50 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold uppercase tracking-wide text-[#0D0D0D]">
          {titulo}
        </span>
        {!disabled && (
          <button
            type="button"
            onClick={limpiar}
            className="text-[11px] text-[#BF8B2A] hover:text-[#0D0D0D] hover:underline font-semibold"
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
        className={`w-full h-28 bg-[#FEFEFE] border border-dashed border-neutral-300 rounded-xl touch-none ${
          disabled ? 'cursor-default opacity-90' : 'cursor-crosshair'
        }`}
      />

      <input
        type="text"
        disabled={disabled}
        placeholder="Escribe el nombre de quien firma…"
        value={nombre}
        onChange={(e) => onNombreChange(e.target.value)}
        onBlur={onNombreBlur}
        className="w-full border border-neutral-200 rounded-xl bg-[#FEFEFE] px-3 py-1.5 text-xs text-[#0D0D0D] focus-visible:border-[#BF8B2A] focus-visible:outline-none"
      />
    </div>
  );
}

function SelectorProductoOdoo({
  productos,
  valorActual,
  autoFocus = false,
  placeholder = 'Buscar producto...',
  onSeleccionar,
}: {
  productos: Producto[];
  valorActual: string;
  autoFocus?: boolean;
  placeholder?: string;
  onSeleccionar: (prod: Producto) => void;
}) {
  const [texto, setTexto] = useState(valorActual);
  const [abierto, setAbierto] = useState(autoFocus);

  useEffect(() => {
    setTexto(valorActual);
  }, [valorActual]);

  const filtrados = productos
    .filter((p) => {
      const q = texto.trim().toLowerCase();
      if (!q) return true;
      return (
        p.nombre.toLowerCase().includes(q) ||
        p.codigo_barras.toLowerCase().includes(q) ||
        (p.categoria || '').toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      const q = texto.trim().toLowerCase();
      if (!q) return a.nombre.localeCompare(b.nombre);

      const aEmpieza =
        a.nombre.toLowerCase().startsWith(q) || a.codigo_barras.toLowerCase().startsWith(q);
      const bEmpieza =
        b.nombre.toLowerCase().startsWith(q) || b.codigo_barras.toLowerCase().startsWith(q);

      if (aEmpieza && !bEmpieza) return -1;
      if (!aEmpieza && bEmpieza) return 1;
      return a.nombre.localeCompare(b.nombre);
    });

  return (
    <div className="relative w-full">
      <div className="flex items-center border-b border-transparent hover:border-slate-300 focus-within:border-[#017E84]">
        <input
          type="text"
          autoFocus={autoFocus}
          placeholder={placeholder}
          value={texto}
          onFocus={(e) => {
            e.target.select();
            setAbierto(true);
          }}
          onBlur={() => {
            setTimeout(() => {
              setAbierto(false);
              setTexto(valorActual);
            }, 150);
          }}
          onChange={(e) => {
            setTexto(e.target.value);
            setAbierto(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && filtrados.length > 0) {
              e.preventDefault();
              const elegido = filtrados[0];
              setTexto(`[${elegido.codigo_barras}] ${elegido.nombre}`);
              setAbierto(false);
              onSeleccionar(elegido);
            } else if (e.key === 'Escape') {
              setAbierto(false);
              setTexto(valorActual);
            }
          }}
          className="w-full py-1 px-1 text-xs bg-transparent text-slate-800 font-medium focus:outline-none"
        />
        <span className="text-[#017E84] text-[10px] px-1 pointer-events-none">▼</span>
      </div>

      {abierto && (
        <div className="absolute left-0 top-full mt-0.5 w-80 sm:w-96 max-h-56 overflow-y-auto bg-white border border-slate-300 rounded-xs shadow-lg z-40">
          {filtrados.length === 0 ? (
            <div className="px-3 py-2 text-slate-400 text-xs">
              Sin coincidencias para "{texto}"
            </div>
          ) : (
            filtrados.slice(0, 35).map((p, idx) => (
              <button
                key={p.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setTexto(`[${p.codigo_barras}] ${p.nombre}`);
                  setAbierto(false);
                  onSeleccionar(p);
                }}
                className={`w-full text-left px-3 py-1.5 text-xs flex items-center justify-between border-b border-slate-100 last:border-b-0 ${
                  idx === 0 ? 'bg-slate-100 font-medium' : 'hover:bg-teal-50'
                }`}
              >
                <div className="truncate pr-2">
                  <span className="font-mono text-[11px] text-slate-500 mr-1.5">
                    [{p.codigo_barras}]
                  </span>
                  <span className="text-slate-800">{p.nombre}</span>
                </div>
                <span className="text-[11px] text-slate-400 shrink-0">
                  Stock: {p.stock_actual} {p.unidad_medida}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function FichaTransferenciaContenido({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const transferenciaId = Number(id);
  const router = useRouter();
  const claveCache = `operacion_${transferenciaId}`;
  const cacheInicial =
    !Number.isNaN(transferenciaId) && transferenciaId > 0
      ? obtenerCache<CacheOperacionDetalle>(claveCache)
      : null;
  const mapasIniciales = construirMapasLineas(
    cacheInicial?.lineas || [],
    cacheInicial?.transferencia || null
  );

  const [cargando, setCargando] = useState(() => !cacheInicial);
  const [validando, setValidando] = useState(false);
  const [errorCarga, setErrorCarga] = useState('');
  const [perfil, setPerfil] = useState<Perfil | null>(() => obtenerCache<Perfil>('perfil_actual'));
  const [transferencia, setTransferencia] = useState<Transferencia | null>(
    () => cacheInicial?.transferencia || null
  );
  const [lineas, setLineas] = useState<LineaTransferencia[]>(() => cacheInicial?.lineas || []);

  const [demandasEditables, setDemandasEditables] = useState<Record<number, string>>(
    () => mapasIniciales.demandas
  );
  const [cantidadesEditables, setCantidadesEditables] = useState<Record<number, string>>(
    () => mapasIniciales.cantidades
  );
  const [costosEditables, setCostosEditables] = useState<Record<number, string>>(
    () => mapasIniciales.costos
  );
  const [preciosEditables, setPreciosEditables] = useState<Record<number, string>>(
    () => mapasIniciales.precios
  );

  const [agregandoLinea, setAgregandoLinea] = useState(false);
  const [demandaNuevaLinea, setDemandaNuevaLinea] = useState('1');

  const [mensajes, setMensajes] = useState<MensajeChatter[]>(() => cacheInicial?.mensajes || []);
  const [productos, setProductos] = useState<Producto[]>(
    () => obtenerCache<Producto[]>('productos') || []
  );

  const [cabecera, setCabecera] = useState(() =>
    construirCabeceraInicial(cacheInicial?.transferencia || null)
  );

  const [tab, setTab] = useState<'operaciones' | 'adicional' | 'nota'>('operaciones');
  const [modoChatter, setModoChatter] = useState<'ninguno' | 'mensaje' | 'nota'>('ninguno');
  const [textoChatter, setTextoChatter] = useState('');

  const cargarFicha = async (silencioso = false) => {
    iniciarCargaGlobal();
    try {
      if (!silencioso && !obtenerCache<CacheOperacionDetalle>(claveCache)) {
        setCargando(true);
      }
      setErrorCarga('');
      const [{ perfil: p }, datos, prods] = await Promise.all([
        inventarioService.obtenerSesionYPerfil(),
        inventarioService.obtenerTransferenciaPorId(transferenciaId),
        inventarioService.listarProductos(),
      ]);

      setPerfil(p);
      setProductos(prods);
      setLineas(datos.lineas);
      if (p) guardarCache('perfil_actual', p);
      guardarCache('productos', prods);

      const mapas = construirMapasLineas(datos.lineas, datos.transferencia);
      setDemandasEditables(mapas.demandas);
      setCantidadesEditables(mapas.cantidades);
      setCostosEditables(mapas.costos);
      setPreciosEditables(mapas.precios);
      setMensajes(datos.mensajes);

      if (datos.transferencia) {
        setTransferencia(datos.transferencia);
        setCabecera(construirCabeceraInicial(datos.transferencia));
        guardarCache<CacheOperacionDetalle>(claveCache, {
          transferencia: datos.transferencia,
          lineas: datos.lineas,
          mensajes: datos.mensajes,
        });
      } else {
        setErrorCarga('No se encontró el documento solicitado.');
      }
    } catch (err) {
      console.error(err);
      setErrorCarga('Error al conectar con la base de datos.');
    } finally {
      if (!silencioso) setCargando(false);
      finalizarCargaGlobal();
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
    iniciarCargaGlobal();
    try {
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
      invalidarCache(claveCache, 'operaciones*', 'pedidos_recientes');
    } finally {
      finalizarCargaGlobal();
    }
  };

  const handleCambiarTipoCliente = async (nuevoTipo: 'ESTACION_33' | 'EXTERNO') => {
    if (!transferencia || transferencia.estado === 'Hecho' || transferencia.estado === 'Cancelado') {
      return;
    }

    iniciarCargaGlobal();
    try {
      await inventarioService.actualizarTransferencia(transferencia.id, {
        tipo_cliente: nuevoTipo,
      });

      const nuevosPrecios: Record<number, string> = {};
      for (const l of lineas) {
        const prod = productos.find((p) => p.id === l.producto_id);
        const precioAplicar =
          nuevoTipo === 'ESTACION_33'
            ? Number(prod?.precio_est33 ?? l.productos?.precio_est33 ?? 0)
            : Number(prod?.precio_otros ?? l.productos?.precio_otros ?? 0);

        nuevosPrecios[l.id] = String(precioAplicar);
        await inventarioService.actualizarLinea(l.id, { precio_unitario: precioAplicar });
      }

      setPreciosEditables(nuevosPrecios);
      setTransferencia({ ...transferencia, tipo_cliente: nuevoTipo });
      invalidarCache(claveCache, 'operaciones*', 'movimientos_reporte');
      await cargarFicha(true);
    } finally {
      finalizarCargaGlobal();
    }
  };

  const handleSeleccionarProductoNuevo = async (prod: Producto) => {
    if (!transferencia) return;
    const demandaNum = parseFloat(demandaNuevaLinea) || 1;
    const costoActual = Number(prod.costo || 0);
    const precioSegunTarifa =
      transferencia.tipo_cliente === 'EXTERNO'
        ? Number(prod.precio_otros ?? prod.precio_venta ?? 0)
        : Number(prod.precio_est33 ?? prod.precio_venta ?? 0);

    iniciarCargaGlobal();
    try {
      const { error } = await inventarioService.agregarLinea(
        transferencia.id,
        prod.id,
        demandaNum,
        demandaNum,
        costoActual,
        precioSegunTarifa
      );

      if (error) {
        alert('Error al agregar producto: ' + error.message);
        return;
      }

      setDemandaNuevaLinea('1');
      setAgregandoLinea(false);
      invalidarCache(claveCache, `pedido_lineas_${transferencia.id}`, 'movimientos_reporte');
      await cargarFicha(true);
    } finally {
      finalizarCargaGlobal();
    }
  };

  const handleCambiarProductoEnLinea = async (lineaId: number, prod: Producto) => {
    const costoProd = Number(prod.costo || 0);
    const precioProd =
      transferencia?.tipo_cliente === 'EXTERNO'
        ? Number(prod.precio_otros ?? prod.precio_venta ?? 0)
        : Number(prod.precio_est33 ?? prod.precio_venta ?? 0);

    setLineas((prev) =>
      prev.map((l) =>
        l.id === lineaId
          ? {
              ...l,
              producto_id: prod.id,
              costo_unitario: costoProd,
              precio_unitario: precioProd,
              productos: {
                nombre: prod.nombre,
                unidad_medida: prod.unidad_medida,
                codigo_barras: prod.codigo_barras,
                costo: costoProd,
                precio_est33: prod.precio_est33,
                precio_otros: prod.precio_otros,
              },
            }
          : l
      )
    );
    setCostosEditables((prev) => ({ ...prev, [lineaId]: String(costoProd) }));
    setPreciosEditables((prev) => ({ ...prev, [lineaId]: String(precioProd) }));

    iniciarCargaGlobal();
    try {
      await inventarioService.actualizarLinea(lineaId, {
        producto_id: prod.id,
        costo_unitario: costoProd,
        precio_unitario: precioProd,
      });
      invalidarCache(claveCache, `pedido_lineas_${transferenciaId}`, 'movimientos_reporte');
      await cargarFicha(true);
    } finally {
      finalizarCargaGlobal();
    }
  };

  const guardarDemandaLineaEnBD = async (lineaId: number) => {
    const texto = demandasEditables[lineaId] ?? '0';
    const num = parseFloat(texto);
    const valorFinal = Number.isNaN(num) || num < 0 ? 0 : num;

    setDemandasEditables((prev) => ({ ...prev, [lineaId]: String(valorFinal) }));
    setCantidadesEditables((prev) => ({ ...prev, [lineaId]: String(valorFinal) }));
    setLineas((prev) =>
      prev.map((l) =>
        l.id === lineaId ? { ...l, demanda: valorFinal, cantidad_real: valorFinal } : l
      )
    );

    iniciarCargaGlobal();
    try {
      await inventarioService.actualizarLinea(lineaId, {
        demanda: valorFinal,
        cantidad_real: valorFinal,
      });
      invalidarCache(claveCache, `pedido_lineas_${transferenciaId}`, 'movimientos_reporte');
    } finally {
      finalizarCargaGlobal();
    }
  };

  const guardarCantidadLineaEnBD = async (lineaId: number) => {
    const texto = cantidadesEditables[lineaId] ?? '0';
    const num = parseFloat(texto);
    const valorFinal = Number.isNaN(num) || num < 0 ? 0 : num;

    setCantidadesEditables((prev) => ({ ...prev, [lineaId]: String(valorFinal) }));
    setLineas((prev) =>
      prev.map((l) => (l.id === lineaId ? { ...l, cantidad_real: valorFinal } : l))
    );

    iniciarCargaGlobal();
    try {
      await inventarioService.actualizarCantidadLinea(lineaId, valorFinal);
      invalidarCache(claveCache, `pedido_lineas_${transferenciaId}`, 'movimientos_reporte');
    } finally {
      finalizarCargaGlobal();
    }
  };

  const guardarCostoLineaEnBD = async (lineaId: number) => {
    const texto = costosEditables[lineaId] ?? '0';
    const num = parseFloat(texto);
    const costoFinal = Number.isNaN(num) || num < 0 ? 0 : num;

    setCostosEditables((prev) => ({ ...prev, [lineaId]: String(costoFinal) }));
    setLineas((prev) =>
      prev.map((l) => (l.id === lineaId ? { ...l, costo_unitario: costoFinal } : l))
    );

    iniciarCargaGlobal();
    try {
      await inventarioService.actualizarLinea(lineaId, { costo_unitario: costoFinal });
      invalidarCache(claveCache, 'movimientos_reporte');
    } finally {
      finalizarCargaGlobal();
    }
  };

  const guardarPrecioLineaEnBD = async (lineaId: number) => {
    const texto = preciosEditables[lineaId] ?? '0';
    const num = parseFloat(texto);
    const precioFinal = Number.isNaN(num) || num < 0 ? 0 : num;

    setPreciosEditables((prev) => ({ ...prev, [lineaId]: String(precioFinal) }));
    setLineas((prev) =>
      prev.map((l) => (l.id === lineaId ? { ...l, precio_unitario: precioFinal } : l))
    );

    iniciarCargaGlobal();
    try {
      await inventarioService.actualizarLinea(lineaId, { precio_unitario: precioFinal });
      invalidarCache(claveCache, `pedido_lineas_${transferenciaId}`, 'movimientos_reporte');
    } finally {
      finalizarCargaGlobal();
    }
  };

  const handleEliminarLinea = async (lineaId: number) => {
    iniciarCargaGlobal();
    try {
      await inventarioService.eliminarLinea(lineaId);
      invalidarCache(claveCache, `pedido_lineas_${transferenciaId}`, 'movimientos_reporte');
      await cargarFicha(true);
    } finally {
      finalizarCargaGlobal();
    }
  };

  const cambiarEstado = async (nuevoEstado: 'Disponible' | 'Hecho' | 'Cancelado') => {
    if (!transferencia || validando) return;

    iniciarCargaGlobal();
    try {
      setValidando(true);

      if (nuevoEstado === 'Disponible') {
        if (lineas.length === 0) {
          alert('Agrega al menos un producto antes de marcar como por realizar.');
          return;
        }

        for (const linea of lineas) {
          const textoDemanda = demandasEditables[linea.id] ?? String(linea.demanda);
          const demandaFinal = parseFloat(textoDemanda) || 0;
          const textoCosto = costosEditables[linea.id] ?? String(linea.costo_unitario || 0);
          const costoFinal = parseFloat(textoCosto) || 0;
          const textoPrecio = preciosEditables[linea.id] ?? String(linea.precio_unitario || 0);
          const precioFinal = parseFloat(textoPrecio) || 0;

          await inventarioService.actualizarLinea(linea.id, {
            demanda: demandaFinal,
            cantidad_real: demandaFinal,
            costo_unitario: costoFinal,
            precio_unitario: precioFinal,
          });
        }

        await notificarStaffPorWhatsApp({
          evento: 'ORDEN_EN_CURSO',
          folio: transferencia.folio,
          tipo: transferencia.tipo,
          cliente: cabecera.contacto || transferencia.contacto,
          items: lineas.map((l) => ({
            codigo: l.productos?.codigo_barras,
            nombre: l.productos?.nombre || 'Producto',
            cantidad: parseFloat(demandasEditables[l.id] ?? String(l.demanda)) || 0,
            unidad: l.productos?.unidad_medida,
          })),
          nota: cabecera.nota,
        });
      }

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

        const movimientosParaAplicar: {
          producto_id: number;
          cantidad: number;
          costo_unitario?: number;
        }[] = [];

        for (const linea of lineas) {
          const texto = cantidadesEditables[linea.id] ?? String(linea.demanda);
          const val = parseFloat(texto);
          const cantidadRealFinal = Number.isNaN(val) || val < 0 ? 0 : val;

          const textoCosto = costosEditables[linea.id] ?? String(linea.costo_unitario || 0);
          const costoFinal = parseFloat(textoCosto) || 0;

          const textoPrecio = preciosEditables[linea.id] ?? String(linea.precio_unitario || 0);
          const precioFinal = parseFloat(textoPrecio) || 0;

          await inventarioService.actualizarLinea(linea.id, {
            cantidad_real: cantidadRealFinal,
            costo_unitario: costoFinal,
            precio_unitario: precioFinal,
          });

          movimientosParaAplicar.push({
            producto_id: linea.producto_id,
            cantidad: cantidadRealFinal,
            costo_unitario: transferencia.tipo === 'ENTRADA' ? costoFinal : undefined,
          });
        }

        const { error: errorStock } = await inventarioService.aplicarMovimientoStock(
          transferencia.tipo,
          movimientosParaAplicar
        );

        if (errorStock) {
          alert(errorStock.message);
          return;
        }

        if (transferencia.tipo === 'SALIDA') {
          await notificarStaffPorWhatsApp({
            evento: 'PEDIDO_ENTREGADO',
            folio: transferencia.folio,
            tipo: 'SALIDA',
            cliente: cabecera.contacto || transferencia.contacto,
            items: lineas.map((l) => ({
              codigo: l.productos?.codigo_barras,
              nombre: l.productos?.nombre || 'Producto',
              cantidad: parseFloat(cantidadesEditables[l.id] ?? String(l.demanda)) || 0,
              unidad: l.productos?.unidad_medida,
              precio: parseFloat(preciosEditables[l.id] ?? String(l.precio_unitario || 0)) || 0,
            })),
            total: totalMonetario,
            entregadoPor: cabecera.firma_entrega_nombre,
            recibidoPor: cabecera.firma_recibe_nombre,
            nota: cabecera.nota,
          });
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

      invalidarCache(
        claveCache,
        `pedido_lineas_${transferencia.id}`,
        'operaciones*',
        'pedidos_recientes',
        'movimientos_reporte',
        ...(nuevoEstado === 'Hecho' ? ['productos', 'historial_precios'] : [])
      );

      await cargarFicha();
    } finally {
      setValidando(false);
      finalizarCargaGlobal();
    }
  };

  const handleEnviarChatter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferencia || !textoChatter.trim()) return;

    iniciarCargaGlobal();
    try {
      await inventarioService.agregarMensaje(
        transferencia.id,
        perfil?.nombre || perfil?.email || 'Usuario',
        textoChatter.trim(),
        modoChatter === 'nota'
      );

      setTextoChatter('');
      setModoChatter('ninguno');
      invalidarCache(claveCache);
      await cargarFicha(true);
    } finally {
      finalizarCargaGlobal();
    }
  };

  const handleNuevaDesdeFicha = async () => {
    if (!transferencia) return;
    iniciarCargaGlobal();
    try {
      const { user, perfil: perfilActual } = await inventarioService.obtenerSesionYPerfil();
      const email = perfilActual?.email || user?.email;
      if (!email) return;

      const { data } = await inventarioService.crearTransferencia(
        transferencia.tipo,
        email,
        perfilActual?.nombre || email
      );
      invalidarCache('operaciones*', 'pedidos_recientes', 'movimientos_reporte');
      if (data) router.push(`/operaciones/${data.id}`);
    } finally {
      finalizarCargaGlobal();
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

  if (errorCarga || (!cargando && !transferencia)) {
    return (
      <div className="p-6 text-xs space-y-2">
        <p className="text-red-600 font-medium">{errorCarga || 'Documento no disponible.'}</p>
        <button onClick={() => router.push('/operaciones')} className="text-[#017E84] underline">
          Volver a operaciones
        </button>
      </div>
    );
  }

  const esEntrada = transferencia?.tipo === 'ENTRADA';
  const esBorrador = transferencia?.estado === 'Borrador';
  const esDisponible = transferencia?.estado === 'Disponible';
  const esSoloLectura =
    !transferencia || transferencia.estado === 'Hecho' || transferencia.estado === 'Cancelado';

  const mostrarCantidadRealYFirmas =
    transferencia?.estado === 'Disponible' || transferencia?.estado === 'Hecho';

  const firmasCompletas =
    Boolean(cabecera.firma_entrega_data) &&
    Boolean(cabecera.firma_entrega_nombre.trim()) &&
    Boolean(cabecera.firma_recibe_data) &&
    Boolean(cabecera.firma_recibe_nombre.trim());

  const totalMonetario = lineas.reduce((acc, l) => {
    const cant = parseFloat(cantidadesEditables[l.id] ?? String(l.cantidad_real ?? l.demanda)) || 0;
    const unitario = esEntrada
      ? parseFloat(costosEditables[l.id] ?? String(l.costo_unitario || 0)) || 0
      : parseFloat(preciosEditables[l.id] ?? String(l.precio_unitario || 0)) || 0;
    return acc + cant * unitario;
  }, 0);

  return (
    <div className="min-h-screen bg-[#F2F2F2] text-[#0D0D0D] flex flex-col">
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 space-y-4">
        <div className="roal-card px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs print:hidden">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleNuevaDesdeFicha}
              className="border border-neutral-200 bg-[#FEFEFE] hover:bg-[#F2F2F2] text-[#0D0D0D] font-semibold px-3 py-1.5 rounded-xl"
            >
              + Nuevo
            </button>
            <div>
              <div className="flex items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => router.push('/')}
                  className="text-[#BF8B2A] hover:text-[#0D0D0D] font-semibold"
                >
                  Resumen de inventario
                </button>
                <span className="text-neutral-300">/</span>
                <button
                  type="button"
                  onClick={() =>
                    router.push(
                      transferencia ? `/operaciones?tipo=${transferencia.tipo}` : '/operaciones'
                    )
                  }
                  className="text-[#BF8B2A] hover:text-[#0D0D0D] font-semibold"
                >
                  {esEntrada ? 'Recepciones' : 'Órdenes de entrega'}
                </button>
              </div>
              <div className="font-bold text-[#0D0D0D] text-base">
                {transferencia?.folio || `Operación #${transferenciaId}`}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {esBorrador && (
              <button
                type="button"
                disabled={validando}
                onClick={() => cambiarEstado('Disponible')}
                className="roal-btn-primary px-4 py-2 cursor-pointer"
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
                className="roal-btn-primary px-4 py-2 cursor-pointer"
              >
                {validando ? 'Validando…' : 'Validar'}
              </button>
            )}

            {!esSoloLectura && (
              <button
                type="button"
                disabled={validando}
                onClick={() => cambiarEstado('Cancelado')}
                className="border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold px-3.5 py-2 rounded-xl"
              >
                Cancelar
              </button>
            )}

            <button
              type="button"
              onClick={() => window.print()}
              className="border border-neutral-200 bg-[#FEFEFE] hover:bg-[#F2F2F2] px-3.5 py-2 rounded-xl font-medium"
            >
              🖨 Imprimir
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
          <div className="lg:col-span-2 print:col-span-3">
            <div className="roal-card p-6 print:border-0 print:shadow-none">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
                <div className="text-2xl font-bold text-[#0D0D0D]">
                  {transferencia?.folio || `Operación #${transferenciaId}`}
                </div>
                <div className="flex items-center gap-1.5 bg-[#F2F2F2] p-1 rounded-xl text-xs">
                  {(['Borrador', 'Disponible', 'Hecho'] as const).map((est) => {
                    const activo = transferencia?.estado === est;
                    return (
                      <span
                        key={est}
                        className={`px-3 py-1 rounded-lg font-semibold ${
                          activo
                            ? 'bg-[#0D0D0D] text-[#F2CA50] shadow-xs'
                            : 'text-neutral-400'
                        }`}
                      >
                        {est}
                      </span>
                    );
                  })}
                </div>
              </div>

            <div className="grid md:grid-cols-2 gap-x-10 gap-y-3 text-xs mb-6">
              <div className="space-y-3">
                <div className="grid grid-cols-3 items-center">
                  <label className="font-semibold text-slate-700">
                    {esEntrada ? 'Recibir de (Proveedor)' : 'Entregar a'}
                  </label>
                  <input
                    type="text"
                    disabled={esSoloLectura}
                    placeholder={esEntrada ? 'Nombre del proveedor' : 'Estación 33 / Cliente'}
                    value={cabecera.contacto}
                    onChange={(e) => setCabecera({ ...cabecera, contacto: e.target.value })}
                    onBlur={() => guardarCabecera()}
                    className="col-span-2 border-b border-slate-200 focus:border-[#017E84] focus:outline-none py-1 text-slate-700"
                  />
                </div>

                <div className="grid grid-cols-3 items-center">
                  <label className="font-semibold text-slate-700">Tipo de operación</label>
                  <div className="col-span-2 text-slate-600 py-1">
                    {esEntrada ? 'ROAL: Recepciones' : 'ROAL: Órdenes de entrega'}
                  </div>
                </div>

                {!esEntrada && (
                  <div className="grid grid-cols-3 items-center">
                    <label className="font-semibold text-[#0D0D0D]">Lista de precios</label>
                    <div className="col-span-2 flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={esSoloLectura}
                        onClick={() => handleCambiarTipoCliente('ESTACION_33')}
                        className={`px-3 py-1 rounded-xl font-semibold text-[11px] border transition-colors ${
                          (transferencia?.tipo_cliente || 'ESTACION_33') === 'ESTACION_33'
                            ? 'bg-[#0D0D0D] text-[#F2CA50] border-[#0D0D0D]'
                            : 'bg-[#FEFEFE] text-neutral-600 border-neutral-200'
                        }`}
                      >
                        Estación 33
                      </button>
                      <button
                        type="button"
                        disabled={esSoloLectura}
                        onClick={() => handleCambiarTipoCliente('EXTERNO')}
                        className={`px-3 py-1 rounded-xl font-semibold text-[11px] border transition-colors ${
                          transferencia?.tipo_cliente === 'EXTERNO'
                            ? 'bg-[#0D0D0D] text-[#F2CA50] border-[#0D0D0D]'
                            : 'bg-[#FEFEFE] text-neutral-600 border-neutral-200'
                        }`}
                      >
                        Cliente Normal
                      </button>
                    </div>
                  </div>
                )}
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
                    placeholder="Factura / Remisión / Pedido"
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

            <div className="border-b border-neutral-200 flex gap-6 text-xs print:hidden mb-3">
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
                  className={`pb-2.5 font-semibold border-b-2 -mb-px transition-colors ${
                    tab === t.id
                      ? 'border-[#BF8B2A] text-[#0D0D0D]'
                      : 'border-transparent text-neutral-400 hover:text-neutral-700'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {tab === 'operaciones' && (
              <div className="overflow-visible">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-700 font-semibold">
                      <th className="py-2.5 px-2">Producto</th>
                      <th className="py-2.5 px-2 text-right w-24">Demanda</th>
                      {mostrarCantidadRealYFirmas && (
                        <th className="py-2.5 px-2 text-right w-28 text-[#017E84]">
                          {esEntrada ? 'Recibido' : 'Entregado'}
                        </th>
                      )}
                      {esEntrada ? (
                        <th className="py-2.5 px-2 text-right w-28 text-[#714B67]">
                          Costo unit. ($)
                        </th>
                      ) : (
                        <th className="py-2.5 px-2 text-right w-28 text-[#017E84]">
                          Precio unit. ($)
                        </th>
                      )}
                      <th className="py-2.5 px-2 text-right w-20">Unidad</th>
                      {esBorrador && <th className="py-2.5 px-2 w-8 print:hidden"></th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {cargando && lineas.length === 0 ? (
                      <SkeletonFilasTabla
                        columnas={mostrarCantidadRealYFirmas ? 5 : 4}
                        filas={6}
                      />
                    ) : (
                      lineas.map((l) => {
                      const etiquetaProducto = `[${l.productos?.codigo_barras || ''}] ${
                        l.productos?.nombre || ''
                      }`;
                      const demandaInput = demandasEditables[l.id] ?? String(l.demanda ?? 0);
                      const cantRealInput =
                        cantidadesEditables[l.id] ?? String(l.cantidad_real ?? l.demanda);
                      const costoInput =
                        costosEditables[l.id] ??
                        String(l.costo_unitario || l.productos?.costo || 0);
                      const precioInput =
                        preciosEditables[l.id] ?? String(l.precio_unitario || 0);

                      const numReal = parseFloat(cantRealInput) || 0;
                      const numCosto = parseFloat(costoInput) || 0;
                      const numPrecio = parseFloat(precioInput) || 0;
                      const hayDiferencia = numReal !== Number(l.demanda);
                      const cambioCosto =
                        l.productos?.costo !== undefined &&
                        numCosto !== Number(l.productos.costo);

                      return (
                        <tr key={l.id} className="hover:bg-slate-50">
                          <td className="py-1.5 px-2">
                            {esBorrador ? (
                              <SelectorProductoOdoo
                                productos={productos}
                                valorActual={etiquetaProducto}
                                onSeleccionar={(prod) => handleCambiarProductoEnLinea(l.id, prod)}
                              />
                            ) : (
                              <span className="font-medium text-slate-800">{etiquetaProducto}</span>
                            )}
                          </td>

                          <td className="py-1.5 px-2 text-right">
                            {esBorrador ? (
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={demandaInput}
                                onFocus={(e) => e.target.select()}
                                onChange={(e) =>
                                  setDemandasEditables((prev) => ({
                                    ...prev,
                                    [l.id]: e.target.value,
                                  }))
                                }
                                onBlur={() => guardarDemandaLineaEnBD(l.id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    guardarDemandaLineaEnBD(l.id);
                                    setAgregandoLinea(true);
                                  }
                                }}
                                className="w-20 border-b border-transparent hover:border-slate-300 focus:border-[#017E84] px-1 py-1 text-right font-medium text-slate-800 focus:outline-none bg-transparent"
                              />
                            ) : (
                              <span className="text-slate-600 font-medium">
                                {Number(l.demanda).toFixed(2)}
                              </span>
                            )}
                          </td>

                          {mostrarCantidadRealYFirmas && (
                            <td className="py-1.5 px-2 text-right">
                              {esSoloLectura ? (
                                <span
                                  className={`font-semibold ${
                                    hayDiferencia ? 'text-amber-700' : 'text-slate-800'
                                  }`}
                                >
                                  {numReal.toFixed(2)}
                                </span>
                              ) : (
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={cantRealInput}
                                  onFocus={(e) => e.target.select()}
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

                          {esEntrada ? (
                            <td className="py-1.5 px-2 text-right">
                              {esSoloLectura ? (
                                <span className="font-semibold text-slate-800">
                                  ${numCosto.toFixed(2)}
                                </span>
                              ) : (
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={costoInput}
                                  onFocus={(e) => e.target.select()}
                                  onChange={(e) =>
                                    setCostosEditables((prev) => ({
                                      ...prev,
                                      [l.id]: e.target.value,
                                    }))
                                  }
                                  onBlur={() => guardarCostoLineaEnBD(l.id)}
                                  className={`w-24 border rounded-xs px-2 py-1 text-right font-semibold focus:outline-none focus:border-[#714B67] ${
                                    cambioCosto
                                      ? 'border-purple-400 bg-purple-50 text-[#714B67]'
                                      : 'border-slate-300 bg-white text-slate-800'
                                  }`}
                                />
                              )}
                            </td>
                          ) : (
                            <td className="py-1.5 px-2 text-right">
                              {esSoloLectura ? (
                                <span className="font-semibold text-slate-800">
                                  ${numPrecio.toFixed(2)}
                                </span>
                              ) : (
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={precioInput}
                                  onFocus={(e) => e.target.select()}
                                  onChange={(e) =>
                                    setPreciosEditables((prev) => ({
                                      ...prev,
                                      [l.id]: e.target.value,
                                    }))
                                  }
                                  onBlur={() => guardarPrecioLineaEnBD(l.id)}
                                  className="w-24 border border-slate-300 rounded-xs px-2 py-1 text-right font-semibold bg-white text-slate-800 focus:outline-none focus:border-[#017E84]"
                                />
                              )}
                            </td>
                          )}

                          <td className="py-1.5 px-2 text-right text-slate-500">
                            {l.productos?.unidad_medida}
                          </td>

                          {esBorrador && (
                            <td className="py-1.5 px-2 text-right print:hidden">
                              <button
                                type="button"
                                onClick={() => handleEliminarLinea(l.id)}
                                className="text-slate-400 hover:text-red-600"
                              >
                                🗑
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })
                    )}

                    {agregandoLinea && esBorrador && (
                      <tr className="bg-teal-50/30 print:hidden">
                        <td className="py-1.5 px-2">
                          <SelectorProductoOdoo
                            productos={productos}
                            valorActual=""
                            autoFocus
                            placeholder="Escribe para buscar producto..."
                            onSeleccionar={(prod) => handleSeleccionarProductoNuevo(prod)}
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            value={demandaNuevaLinea}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => setDemandaNuevaLinea(e.target.value)}
                            className="w-20 border-b border-slate-300 px-1 py-1 text-right text-xs bg-transparent focus:outline-none focus:border-[#017E84]"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right text-slate-400">-</td>
                        <td className="py-1.5 px-2 text-right text-slate-400">-</td>
                        <td className="py-1.5 px-2 text-right">
                          <button
                            type="button"
                            onClick={() => setAgregandoLinea(false)}
                            className="text-slate-400 hover:text-slate-600"
                            title="Cancelar línea"
                          >
                            ✕
                          </button>
                        </td>
                      </tr>
                    )}

                    {esBorrador && !agregandoLinea && (
                      <tr className="print:hidden">
                        <td colSpan={5} className="py-2.5 px-2">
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

                {lineas.length > 0 && (
                  <div className="mt-4 pt-3 border-t border-slate-200 flex justify-end text-xs">
                    <div className="bg-slate-50 border border-slate-200 rounded-xs px-4 py-2 text-right">
                      <span className="text-slate-500 mr-3">
                        {esEntrada ? 'Total estimado de compra:' : 'Total estimado de entrega:'}
                      </span>
                      <span className="text-sm font-bold text-slate-800">
                        ${totalMonetario.toFixed(2)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === 'adicional' && (
              <div className="p-4 text-xs space-y-2 text-slate-600">
                <div>
                  <strong>Responsable:</strong> {transferencia?.usuario_email || '-'}
                </div>
                <div>
                  <strong>Creado el:</strong>{' '}
                  {transferencia?.created_at
                    ? new Date(transferencia.created_at).toLocaleString('es-MX')
                    : '-'}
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
                      esEntrada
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
                      esEntrada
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

            <div className="roal-card p-5 flex flex-col print:hidden">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-neutral-100">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setModoChatter(modoChatter === 'mensaje' ? 'ninguno' : 'mensaje')}
                className="roal-btn-primary text-xs px-3 py-1.5 cursor-pointer"
              >
                Enviar mensaje
              </button>
              <button
                type="button"
                onClick={() => setModoChatter(modoChatter === 'nota' ? 'ninguno' : 'nota')}
                className="border border-neutral-200 bg-[#F2F2F2] hover:bg-neutral-200 text-[#0D0D0D] text-xs font-semibold px-3 py-1.5 rounded-xl"
              >
                Nota interna
              </button>
            </div>
            <span className="text-[11px] font-semibold text-[#BF8B2A]">Siguiendo</span>
          </div>

          {modoChatter !== 'ninguno' && (
            <form onSubmit={handleEnviarChatter} className="mt-3 space-y-2">
              <textarea
                rows={2}
                autoFocus
                placeholder={
                  modoChatter === 'nota' ? 'Escribir nota interna…' : 'Enviar mensaje…'
                }
                value={textoChatter}
                onChange={(e) => setTextoChatter(e.target.value)}
                className={`w-full border border-neutral-200 rounded-xl p-2.5 text-xs focus-visible:border-[#BF8B2A] focus-visible:outline-none ${
                  modoChatter === 'nota' ? 'bg-[#F2CA50]/15' : 'bg-[#FEFEFE]'
                }`}
              />
              <button
                type="submit"
                className="roal-btn-primary text-xs px-3.5 py-1.5 cursor-pointer"
              >
                {modoChatter === 'nota' ? 'Registrar' : 'Enviar'}
              </button>
            </form>
          )}

          <div className="mt-4 space-y-4 overflow-y-auto">
            {cargando && mensajes.length === 0 ? (
              <SkeletonListaCompacta filas={4} />
            ) : (
              mensajes.map((m) => (
              <div key={m.id} className="flex items-start gap-2.5 text-xs">
                <div className="w-7 h-7 rounded-full bg-[#0D0D0D] text-[#F2CA50] font-bold flex items-center justify-center shrink-0 uppercase">
                  {m.autor[0]}
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-[#0D0D0D]">{m.autor}</span>
                    <span className="text-[11px] text-neutral-400 tabular-nums">
                      {new Date(m.created_at).toLocaleTimeString('es-MX', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <div
                    className={`mt-1 text-neutral-700 ${
                      m.es_nota_interna
                        ? 'bg-[#F2CA50]/20 p-2 rounded-xl border border-[#BF8B2A]/30'
                        : ''
                    }`}
                  >
                    {m.mensaje}
                  </div>
                </div>
              </div>
            ))
            )}
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}

export default function FichaTransferenciaPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#f9fafb] text-[#374151]">
          <div className="bg-white border-b border-slate-200 px-4 py-2 text-xs font-semibold text-slate-800">
            Operaciones / Documento
          </div>
          <div className="p-4 max-w-5xl">
            <div className="bg-white border border-slate-200 rounded-xs p-4">
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-slate-100">
                  <SkeletonFilasTabla columnas={4} filas={6} />
                </tbody>
              </table>
            </div>
          </div>
        </div>
      }
    >
      <FichaTransferenciaContenido params={params} />
    </Suspense>
  );
}