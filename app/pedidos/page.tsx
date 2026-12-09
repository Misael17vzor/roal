'use client';

import { Suspense, useEffect, useState } from 'react';
import { CATEGORIAS_ROBLES, inventarioService } from '../../services/stockService';
import { supabase } from '../../lib/supabase';
import {
  finalizarCargaGlobal,
  guardarCache,
  iniciarCargaGlobal,
  invalidarCache,
  obtenerCache,
} from '../../lib/cache';
import { notificarStaffPorWhatsApp } from '../../lib/whatsapp';
import { SkeletonFilasTabla, SkeletonListaCompacta } from '../../components/SkeletonTabla';
import { LineaTransferencia, Perfil, Producto, Transferencia } from '../../types/stock';

interface ItemCarrito {
  producto: Producto;
  cantidad: number;
}

function PortalPedidosContenido() {
  const [perfil, setPerfil] = useState<Perfil | null>(() => obtenerCache<Perfil>('perfil_actual'));
  const [productos, setProductos] = useState<Producto[]>(
    () => obtenerCache<Producto[]>('productos') || []
  );
  const [misPedidos, setMisPedidos] = useState<Transferencia[]>(
    () => obtenerCache<Transferencia[]>('pedidos_recientes') || []
  );
  const [cargando, setCargando] = useState(
    () => !(obtenerCache<Producto[]>('productos') && obtenerCache<Perfil>('perfil_actual'))
  );
  const [enviando, setEnviando] = useState(false);

  // Selector de tarifa manual (habilitado para admin y almacenista)
  const [tarifaSeleccionada, setTarifaSeleccionada] = useState<'ESTACION_33' | 'EXTERNO'>('ESTACION_33');
  const [nombreClienteManual, setNombreClienteManual] = useState('');
  const [telefonoClienteManual, setTelefonoClienteManual] = useState('');

  const [busqueda, setBusqueda] = useState('');
  const [categoriaFiltro, setCategoriaFiltro] = useState('TODAS');
  const [carrito, setCarrito] = useState<ItemCarrito[]>([]);
  // Estado auxiliar para permitir escribir decimales cómodamente en los inputs
  const [inputsTexto, setInputsTexto] = useState<Record<number, string>>({});
  const [fechaEntrega, setFechaEntrega] = useState('');
  const [notaPedido, setNotaPedido] = useState('');

  // Estado para el modal de detalle de un pedido anterior
  const [pedidoSeleccionado, setPedidoSeleccionado] = useState<Transferencia | null>(null);
  const [lineasPedidoSeleccionado, setLineasPedidoSeleccionado] = useState<LineaTransferencia[]>([]);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);

  const esAdmin = perfil?.rol === 'admin';
  const esStaff = perfil?.rol === 'admin' || perfil?.rol === 'almacenista';

  const obtenerPrecioActivo = (prod: Producto) => {
    const usarEst33 = esStaff
      ? tarifaSeleccionada === 'ESTACION_33'
      : perfil?.rol === 'estacion33';

    if (usarEst33) {
      return Number(prod.precio_est33 ?? prod.precio_venta ?? 0);
    }
    return Number(prod.precio_otros ?? prod.precio_venta ?? 0);
  };

  const cargarTodo = async () => {
    iniciarCargaGlobal();
    try {
      const [{ perfil: p }, prods] = await Promise.all([
        inventarioService.obtenerSesionYPerfil(),
        inventarioService.listarProductos(),
      ]);
      setPerfil(p);
      setProductos(prods);
      if (p) guardarCache('perfil_actual', p);
      guardarCache('productos', prods);

      if (p?.rol === 'comprador') {
        setTarifaSeleccionada('EXTERNO');
      } else {
        setTarifaSeleccionada('ESTACION_33');
      }

      if (p?.id) {
        let query = supabase
          .from('transferencias')
          .select('*')
          .eq('tipo', 'SALIDA')
          .order('id', { ascending: false })
          .limit(30);

        if (p.rol === 'estacion33' || p.rol === 'comprador') {
          query = query.eq('usuario_id', p.id);
        }

        const { data: pedidos } = await query;
        const listaPedidos = (pedidos as Transferencia[]) || [];
        setMisPedidos(listaPedidos);
        guardarCache('pedidos_recientes', listaPedidos);
      }
    } finally {
      setCargando(false);
      finalizarCargaGlobal();
    }
  };

  useEffect(() => {
    const ahora = new Date();
    ahora.setMinutes(ahora.getMinutes() - ahora.getTimezoneOffset());
    setFechaEntrega(ahora.toISOString().slice(0, 16));
    cargarTodo();
  }, []);

  useEffect(() => {
    const manejarEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPedidoSeleccionado(null);
    };
    window.addEventListener('keydown', manejarEscape);
    return () => window.removeEventListener('keydown', manejarEscape);
  }, []);

  const abrirDetallePedido = async (pedido: Transferencia) => {
    const claveLineas = `pedido_lineas_${pedido.id}`;
    const lineasCache = obtenerCache<LineaTransferencia[]>(claveLineas);

    setPedidoSeleccionado(pedido);
    setLineasPedidoSeleccionado(lineasCache || []);
    setCargandoDetalle(!lineasCache);

    iniciarCargaGlobal();
    try {
      const { data } = await supabase
        .from('transferencia_lineas')
        .select('*, productos(nombre, unidad_medida, codigo_barras, precio_est33, precio_otros)')
        .eq('transferencia_id', pedido.id)
        .order('id', { ascending: true });

      const lineasFrescas = (data as LineaTransferencia[]) || [];
      setLineasPedidoSeleccionado(lineasFrescas);
      guardarCache(claveLineas, lineasFrescas);
    } finally {
      setCargandoDetalle(false);
      finalizarCargaGlobal();
    }
  };

  const repetirPedidoEnCarrito = () => {
    if (!pedidoSeleccionado || lineasPedidoSeleccionado.length === 0) return;

    const nuevoCarrito: ItemCarrito[] = [];
    const nuevosInputs: Record<number, string> = {};

    for (const linea of lineasPedidoSeleccionado) {
      const prod = productos.find((p) => p.id === linea.producto_id);
      if (!prod) continue;
      const cant = Number(linea.demanda || 0);
      if (cant > 0) {
        nuevoCarrito.push({ producto: prod, cantidad: cant });
        nuevosInputs[prod.id] = String(cant);
      }
    }

    if (esStaff && pedidoSeleccionado.tipo_cliente) {
      setTarifaSeleccionada(pedidoSeleccionado.tipo_cliente);
      setNombreClienteManual(pedidoSeleccionado.contacto || '');
      setTelefonoClienteManual(pedidoSeleccionado.telefono_contacto || '');
    }

    setCarrito(nuevoCarrito);
    setInputsTexto(nuevosInputs);
    setPedidoSeleccionado(null);
  };

  const fijarCantidadProducto = (prod: Producto, nuevaCant: number) => {
    const limpia = Number.isNaN(nuevaCant) || nuevaCant < 0 ? 0 : Number(nuevaCant.toFixed(4));

    setInputsTexto((prev) => ({
      ...prev,
      [prod.id]: limpia > 0 ? String(limpia) : '',
    }));

    setCarrito((prev) => {
      if (limpia <= 0) {
        return prev.filter((item) => item.producto.id !== prod.id);
      }
      const existe = prev.find((item) => item.producto.id === prod.id);
      if (existe) {
        return prev.map((item) =>
          item.producto.id === prod.id ? { ...item, cantidad: limpia } : item
        );
      }
      return [...prev, { producto: prod, cantidad: limpia }];
    });
  };

  const manejarCambioInput = (prod: Producto, valorTexto: string) => {
    setInputsTexto((prev) => ({ ...prev, [prod.id]: valorTexto }));

    if (valorTexto.trim() === '') {
      setCarrito((prev) => prev.filter((item) => item.producto.id !== prod.id));
      return;
    }

    const num = parseFloat(valorTexto);
    if (!Number.isNaN(num) && num >= 0) {
      setCarrito((prev) => {
        if (num === 0) return prev.filter((item) => item.producto.id !== prod.id);
        const existe = prev.find((item) => item.producto.id === prod.id);
        if (existe) {
          return prev.map((item) =>
            item.producto.id === prod.id ? { ...item, cantidad: num } : item
          );
        }
        return [...prev, { producto: prod, cantidad: num }];
      });
    }
  };

  const totalPedido = carrito.reduce(
    (acc, item) => acc + item.cantidad * obtenerPrecioActivo(item.producto),
    0
  );

  const handleConfirmarPedido = async () => {
    if (!perfil || carrito.length === 0 || enviando) return;

    const clienteFinal = esStaff
      ? nombreClienteManual.trim() ||
        (tarifaSeleccionada === 'ESTACION_33' ? 'Estación 33' : 'Cliente Mostrador / Externo')
      : perfil.nombre;

    const telefonoFinal = esStaff ? telefonoClienteManual.trim() : perfil.telefono || '';
    const tipoClienteFinal: 'ESTACION_33' | 'EXTERNO' = esStaff
      ? tarifaSeleccionada
      : perfil.rol === 'estacion33'
      ? 'ESTACION_33'
      : 'EXTERNO';

    iniciarCargaGlobal();
    try {
      setEnviando(true);
      let folio = '';
      const { data: folioRpc, error: errFolioRpc } = await supabase.rpc(
        'siguiente_folio_transferencia',
        { p_tipo: 'SALIDA' }
      );
      if (!errFolioRpc && typeof folioRpc === 'string' && folioRpc) {
        folio = folioRpc;
      } else {
        const existentes = await inventarioService.listarTransferencias('SALIDA');
        folio = `WH/OUT/${String(existentes.length + 1).padStart(5, '0')}`;
      }

      const { data: orden, error } = await supabase
        .from('transferencias')
        .insert([
          {
            folio,
            tipo: 'SALIDA',
            tipo_cliente: tipoClienteFinal,
            contacto: clienteFinal,
            telefono_contacto: telefonoFinal,
            fecha_programada: fechaEntrega
              ? new Date(fechaEntrega).toISOString()
              : new Date().toISOString(),
            documento_origen:
              tipoClienteFinal === 'ESTACION_33' ? 'PEDIDO ESTACIÓN 33' : 'PEDIDO CLIENTE NORMAL',
            estado: 'Disponible',
            nota: notaPedido.trim(),
            usuario_id: perfil.id,
            usuario_email: perfil.email,
            firma_entrega_nombre: '',
            firma_entrega_data: '',
            firma_recibe_nombre: '',
            firma_recibe_data: '',
          },
        ])
        .select()
        .single();

      if (error || !orden) {
        alert('Error al crear pedido: ' + (error?.message || 'Error desconocido'));
        return;
      }

      const lineasInsert = carrito.map((item) => ({
        transferencia_id: orden.id,
        producto_id: item.producto.id,
        demanda: item.cantidad,
        cantidad_real: item.cantidad,
        precio_unitario: obtenerPrecioActivo(item.producto),
      }));

      await supabase.from('transferencia_lineas').insert(lineasInsert);

      await inventarioService.agregarMensaje(
        orden.id,
        perfil.nombre,
        `Pedido levantado (${
          tipoClienteFinal === 'ESTACION_33' ? 'Tarifa Estación 33' : 'Tarifa Cliente'
        }) por $${totalPedido.toFixed(2)}`,
        false
      );

      await notificarStaffPorWhatsApp({
        evento: 'NUEVO_PEDIDO',
        folio: orden.folio,
        tipo: 'SALIDA',
        cliente: `${clienteFinal}${telefonoFinal ? ` (${telefonoFinal})` : ''}`,
        items: carrito.map((c) => ({
          codigo: c.producto.codigo_barras,
          nombre: c.producto.nombre,
          cantidad: c.cantidad,
          unidad: c.producto.unidad_medida,
          precio: obtenerPrecioActivo(c.producto),
        })),
        total: totalPedido,
        nota: notaPedido.trim(),
      });

      setCarrito([]);
      setInputsTexto({});
      setNotaPedido('');
      if (esStaff) {
        setNombreClienteManual('');
        setTelefonoClienteManual('');
      }
      invalidarCache('pedidos_recientes', 'operaciones*', 'movimientos_reporte');
      alert(`¡Pedido ${orden.folio} enviado al almacén con éxito!`);
      await cargarTodo();
    } finally {
      setEnviando(false);
      finalizarCargaGlobal();
    }
  };

  const productosVisibles = productos.filter((p) => {
    const q = busqueda.trim().toLowerCase();
    const matchTexto =
      !q ||
      p.nombre.toLowerCase().includes(q) ||
      (p.codigo_barras || '').toLowerCase().includes(q);
    const matchCat =
      categoriaFiltro === 'TODAS' || (p.categoria || '01 INSUMOS') === categoriaFiltro;
    return matchTexto && matchCat;
  });

  const totalDetalleModal = lineasPedidoSeleccionado.reduce((acc, l) => {
    const cant =
      pedidoSeleccionado?.estado === 'Hecho'
        ? Number(l.cantidad_real ?? l.demanda ?? 0)
        : Number(l.demanda ?? 0);
    const precio =
      Number(l.precio_unitario || 0) > 0
        ? Number(l.precio_unitario)
        : pedidoSeleccionado?.tipo_cliente === 'EXTERNO'
        ? Number(l.productos?.precio_otros || 0)
        : Number(l.productos?.precio_est33 || 0);
    return acc + cant * precio;
  }, 0);

  return (
    <div className="min-h-screen bg-[#F2F2F2] text-[#0D0D0D]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        <div className="roal-card px-5 py-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div>
            <h1 className="text-lg font-bold text-[#0D0D0D] tracking-tight">
              Levantar Pedido — ROAL
            </h1>
            <p className="text-[11px] text-neutral-500 mt-0.5">
              Usuario activo: <strong className="text-[#0D0D0D]">{perfil?.nombre || 'Cargando sesión…'}</strong>{' '}
              {perfil?.rol ? `(${perfil.rol})` : ''}
            </p>
          </div>

          {esStaff ? (
            <div className="flex flex-wrap items-center gap-2.5 bg-[#F2F2F2] p-1.5 rounded-xl">
              <span className="font-semibold text-neutral-600 pl-2">Tarifa:</span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setTarifaSeleccionada('ESTACION_33')}
                  className={`px-3.5 py-1.5 rounded-lg font-semibold transition-colors ${
                    tarifaSeleccionada === 'ESTACION_33'
                      ? 'bg-[#0D0D0D] text-[#F2CA50] shadow-xs'
                      : 'bg-transparent text-neutral-600 hover:text-[#0D0D0D]'
                  }`}
                >
                  Estación 33
                </button>
                <button
                  type="button"
                  onClick={() => setTarifaSeleccionada('EXTERNO')}
                  className={`px-3.5 py-1.5 rounded-lg font-semibold transition-colors ${
                    tarifaSeleccionada === 'EXTERNO'
                      ? 'bg-[#0D0D0D] text-[#F2CA50] shadow-xs'
                      : 'bg-transparent text-neutral-600 hover:text-[#0D0D0D]'
                  }`}
                >
                  Cliente Normal
                </button>
              </div>
            </div>
          ) : (
            <span className="px-3.5 py-1.5 rounded-xl bg-[#F2CA50]/25 border border-[#BF8B2A]/40 font-bold text-[#0D0D0D]">
              {perfil?.rol === 'estacion33'
                ? 'Tarifa Preferencial Estación 33'
                : 'Tarifa Cliente'}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
          {/* COLUMNA IZQUIERDA (2/3): Catálogo de productos */}
          <div className="lg:col-span-2 roal-card p-5 space-y-4">
            <div className="flex flex-wrap gap-2.5">
              <input
                type="search"
                name="busqueda_pedido"
                aria-label="Buscar producto o código"
                placeholder="Buscar producto o código ROB-…"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className="flex-1 min-w-[200px] border border-neutral-200 bg-[#FEFEFE] rounded-xl px-3.5 py-2 text-xs focus-visible:border-[#BF8B2A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2CA50]/30"
              />
              <select
                aria-label="Filtrar por categoría"
                value={categoriaFiltro}
                onChange={(e) => setCategoriaFiltro(e.target.value)}
                className="border border-neutral-200 rounded-xl px-3 py-2 text-xs bg-[#FEFEFE] focus-visible:border-[#BF8B2A] focus-visible:outline-none"
              >
                <option value="TODAS">Todas las categorías</option>
                {CATEGORIAS_ROBLES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="overflow-x-auto max-h-[65vh] overflow-y-auto border border-neutral-100 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-[#FEFEFE] border-b border-neutral-200 text-neutral-500 font-semibold z-10">
                  <tr>
                    <th className="py-3 px-3">Código</th>
                    <th className="py-3 px-3">Producto</th>
                    <th className="py-3 px-3">Unidad</th>
                    {esAdmin && (
                      <>
                        <th className="py-3 px-3 text-right text-neutral-400">Costo</th>
                        <th className="py-3 px-3 text-right text-[#BF8B2A]">Est. 33</th>
                        <th className="py-3 px-3 text-right text-[#0D0D0D]">Normal</th>
                      </>
                    )}
                    <th className="py-3 px-3 text-right bg-[#F2F2F2]/60">Precio Aplicado</th>
                    <th className="py-3 px-3 text-center w-36">Cantidad a pedir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {cargando && productos.length === 0 ? (
                    <SkeletonFilasTabla columnas={esAdmin ? 8 : 5} filas={8} />
                  ) : productosVisibles.length === 0 ? (
                    <tr>
                      <td
                        colSpan={esAdmin ? 8 : 5}
                        className="py-8 text-center text-xs text-neutral-400"
                      >
                        No hay productos que coincidan con tu búsqueda.
                      </td>
                    </tr>
                  ) : (
                    productosVisibles.map((p) => {
                      const precioActivo = obtenerPrecioActivo(p);
                      const enCarrito = carrito.find((c) => c.producto.id === p.id);
                      const cantidadActual = enCarrito?.cantidad || 0;
                      const valorInput =
                        inputsTexto[p.id] !== undefined
                          ? inputsTexto[p.id]
                          : cantidadActual > 0
                          ? String(cantidadActual)
                          : '';

                      return (
                        <tr
                          key={p.id}
                          className={`hover:bg-[#F2CA50]/10 transition-colors ${
                            cantidadActual > 0 ? 'bg-[#F2CA50]/15' : ''
                          }`}
                        >
                          <td className="py-2.5 px-3 font-mono text-[11px] text-neutral-500">
                            {p.codigo_barras}
                          </td>
                          <td className="py-2.5 px-3 font-medium text-[#0D0D0D]">{p.nombre}</td>
                          <td className="py-2.5 px-3 text-neutral-500">{p.unidad_medida}</td>

                          {esAdmin && (
                            <>
                              <td className="py-2.5 px-3 text-right tabular-nums text-neutral-400">
                                ${Number(p.costo || 0).toFixed(2)}
                              </td>
                              <td
                                className={`py-2.5 px-3 text-right tabular-nums ${
                                  tarifaSeleccionada === 'ESTACION_33'
                                    ? 'font-bold text-[#BF8B2A]'
                                    : 'text-neutral-500'
                                }`}
                              >
                                ${Number(p.precio_est33 ?? p.precio_venta ?? 0).toFixed(2)}
                              </td>
                              <td
                                className={`py-2.5 px-3 text-right tabular-nums ${
                                  tarifaSeleccionada === 'EXTERNO'
                                    ? 'font-bold text-[#0D0D0D]'
                                    : 'text-neutral-500'
                                }`}
                              >
                                ${Number(p.precio_otros ?? p.precio_venta ?? 0).toFixed(2)}
                              </td>
                            </>
                          )}

                          <td className="py-2.5 px-3 text-right tabular-nums font-bold text-[#0D0D0D] bg-[#F2F2F2]/50">
                            ${precioActivo.toFixed(2)}
                          </td>

                          <td className="py-2 px-3">
                            <div className="flex items-center justify-center">
                              <button
                                type="button"
                                disabled={cantidadActual <= 0}
                                onClick={() =>
                                  fijarCantidadProducto(p, Math.max(0, cantidadActual - 1))
                                }
                                title="Restar 1"
                                aria-label={`Restar 1 a ${p.nombre}`}
                                className="w-7 h-7 flex items-center justify-center border border-neutral-200 bg-[#FEFEFE] hover:bg-[#F2F2F2] disabled:opacity-40 rounded-l-lg font-bold text-[#0D0D0D] transition-colors"
                              >
                                −
                              </button>
                              <input
                                type="number"
                                inputMode="decimal"
                                step="any"
                                min="0"
                                placeholder="0"
                                aria-label={`Cantidad para ${p.nombre}`}
                                value={valorInput}
                                onFocus={(e) => e.target.select()}
                                onChange={(e) => manejarCambioInput(p, e.target.value)}
                                onBlur={() => fijarCantidadProducto(p, cantidadActual)}
                                className={`w-16 h-7 border-y border-neutral-200 text-center tabular-nums text-xs font-bold focus-visible:outline-none focus-visible:border-[#BF8B2A] ${
                                  cantidadActual > 0
                                    ? 'bg-[#F2CA50]/20 text-[#0D0D0D]'
                                    : 'bg-[#FEFEFE] text-neutral-700'
                                }`}
                              />
                              <button
                                type="button"
                                onClick={() => fijarCantidadProducto(p, cantidadActual + 1)}
                                title="Sumar 1"
                                aria-label={`Sumar 1 a ${p.nombre}`}
                                className="w-7 h-7 flex items-center justify-center border border-[#0D0D0D] bg-[#0D0D0D] hover:bg-neutral-800 text-[#F2CA50] rounded-r-lg font-bold transition-colors"
                              >
                                +
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* COLUMNA DERECHA (1/3): Resumen del Pedido Actual + Historial */}
          <div className="space-y-4">
            <div className="roal-card p-5 space-y-3.5">
              <div className="flex items-center justify-between border-b border-neutral-100 pb-2.5">
                <h2 className="text-xs font-bold uppercase tracking-wide text-[#0D0D0D]">
                  Pedido Actual ({carrito.length})
                </h2>
                <span
                  className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                    (esStaff ? tarifaSeleccionada === 'ESTACION_33' : perfil?.rol === 'estacion33')
                      ? 'bg-[#F2CA50]/30 text-[#0D0D0D]'
                      : 'bg-[#0D0D0D] text-[#F2CA50]'
                  }`}
                >
                  {(esStaff ? tarifaSeleccionada === 'ESTACION_33' : perfil?.rol === 'estacion33')
                    ? 'TARIFA EST. 33'
                    : 'TARIFA NORMAL'}
                </span>
              </div>

              {esStaff && (
                <div className="space-y-2.5 bg-[#F2F2F2]/70 p-3 rounded-xl text-xs">
                  <div>
                    <label
                      htmlFor="pedido-cliente-manual"
                      className="block font-semibold text-[#0D0D0D] mb-1"
                    >
                      Nombre del cliente / sucursal
                    </label>
                    <input
                      id="pedido-cliente-manual"
                      type="text"
                      placeholder={
                        tarifaSeleccionada === 'ESTACION_33'
                          ? 'Ej. Estación 33 Domingo Arrieta…'
                          : 'Ej. Restaurante El Mirador…'
                      }
                      value={nombreClienteManual}
                      onChange={(e) => setNombreClienteManual(e.target.value)}
                      className="w-full border border-neutral-200 bg-[#FEFEFE] rounded-xl px-3 py-1.5 focus-visible:border-[#BF8B2A] focus-visible:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="pedido-tel-manual"
                      className="block font-semibold text-[#0D0D0D] mb-1"
                    >
                      Teléfono WhatsApp del cliente (opcional)
                    </label>
                    <input
                      id="pedido-tel-manual"
                      type="tel"
                      inputMode="tel"
                      placeholder="6181234567"
                      value={telefonoClienteManual}
                      onChange={(e) => setTelefonoClienteManual(e.target.value)}
                      className="w-full border border-neutral-200 bg-[#FEFEFE] rounded-xl px-3 py-1.5 focus-visible:border-[#BF8B2A] focus-visible:outline-none"
                    />
                  </div>
                </div>
              )}

              {carrito.length === 0 ? (
                <p className="text-xs text-neutral-400 py-4 text-center">
                  Escribe la cantidad o usa −/+ en la lista para armar el pedido.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                  {carrito.map((item) => {
                    const precioUnit = obtenerPrecioActivo(item.producto);
                    const valTexto =
                      inputsTexto[item.producto.id] !== undefined
                        ? inputsTexto[item.producto.id]
                        : String(item.cantidad);

                    return (
                      <div
                        key={item.producto.id}
                        className="flex items-center justify-between gap-2 text-xs border-b border-neutral-100 pb-2"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-[#0D0D0D] truncate">
                            {item.producto.nombre}
                          </div>
                          <div className="text-[11px] text-neutral-500 tabular-nums">
                            ${precioUnit.toFixed(2)} × {item.producto.unidad_medida} ={' '}
                            <strong className="text-[#0D0D0D]">
                              ${(precioUnit * item.cantidad).toFixed(2)}
                            </strong>
                          </div>
                        </div>

                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            inputMode="decimal"
                            step="any"
                            min="0"
                            aria-label={`Cantidad en carrito de ${item.producto.nombre}`}
                            value={valTexto}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => manejarCambioInput(item.producto, e.target.value)}
                            onBlur={() => fijarCantidadProducto(item.producto, item.cantidad)}
                            className="w-16 border border-neutral-200 rounded-lg px-2 py-1 text-right tabular-nums font-semibold"
                          />
                          <button
                            type="button"
                            onClick={() => fijarCantidadProducto(item.producto, 0)}
                            title="Quitar del pedido"
                            aria-label={`Quitar ${item.producto.nombre} del pedido`}
                            className="text-neutral-400 hover:text-rose-600 px-1 transition-colors"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="space-y-2.5 pt-2 text-xs">
                <div>
                  <label
                    htmlFor="pedido-fecha"
                    className="block font-semibold text-[#0D0D0D] mb-1"
                  >
                    Fecha y hora requerida de entrega
                  </label>
                  <input
                    id="pedido-fecha"
                    type="datetime-local"
                    value={fechaEntrega}
                    onChange={(e) => setFechaEntrega(e.target.value)}
                    className="w-full border border-neutral-200 bg-[#FEFEFE] rounded-xl px-3 py-1.5 text-xs focus-visible:border-[#BF8B2A] focus-visible:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pedido-nota"
                    className="block font-semibold text-[#0D0D0D] mb-1"
                  >
                    Notas o indicaciones
                  </label>
                  <textarea
                    id="pedido-nota"
                    rows={2}
                    placeholder="Ej. Entregar antes de las 2:00 PM…"
                    value={notaPedido}
                    onChange={(e) => setNotaPedido(e.target.value)}
                    className="w-full border border-neutral-200 bg-[#FEFEFE] rounded-xl p-2.5 text-xs focus-visible:border-[#BF8B2A] focus-visible:outline-none"
                  />
                </div>

                <div className="flex items-center justify-between pt-2.5 border-t border-neutral-100 text-sm font-bold text-[#0D0D0D]">
                  <span>Total estimado:</span>
                  <span className="text-[#BF8B2A] tabular-nums">${totalPedido.toFixed(2)}</span>
                </div>

                <button
                  type="button"
                  disabled={carrito.length === 0 || enviando}
                  onClick={handleConfirmarPedido}
                  className="roal-btn-primary w-full py-2.5 cursor-pointer"
                >
                  {enviando ? 'Enviando pedido…' : 'Confirmar Pedido'}
                </button>
              </div>
            </div>

            {/* HISTORIAL DE PEDIDOS RECIENTES */}
            <div className="roal-card p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-neutral-100 pb-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#0D0D0D]">
                  {esStaff ? 'Últimos Pedidos Levantados' : 'Mis Pedidos Recientes'} (
                  {misPedidos.length})
                </h3>
                {misPedidos.length > 0 && (
                  <span className="text-[10px] text-neutral-400">Clic para ver detalle</span>
                )}
              </div>

              {cargando && misPedidos.length === 0 ? (
                <SkeletonListaCompacta filas={5} />
              ) : misPedidos.length === 0 ? (
                <p className="text-xs text-neutral-400">Aún no hay pedidos registrados.</p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {misPedidos.map((ped) => (
                    <button
                      key={ped.id}
                      type="button"
                      onClick={() => abrirDetallePedido(ped)}
                      className="w-full text-left flex items-center justify-between text-xs border border-neutral-100 hover:border-[#BF8B2A]/60 hover:bg-[#F2CA50]/10 rounded-xl px-3 py-2.5 transition-colors group"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="font-semibold text-[#0D0D0D] flex items-center gap-1.5">
                          <span>{ped.folio}</span>
                          <span className="text-neutral-300 font-normal">—</span>
                          <span className="truncate max-w-[140px]">{ped.contacto}</span>
                        </div>
                        <div className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
                          {new Date(ped.fecha_programada).toLocaleDateString('es-MX')} •{' '}
                          {ped.tipo_cliente === 'ESTACION_33' ? 'Estación 33' : 'Cliente Normal'}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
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
                        <span className="text-neutral-300 group-hover:text-[#BF8B2A] text-xs">›</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* MODAL DE DETALLE DEL PEDIDO ANTERIOR */}
      {pedidoSeleccionado && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Detalle del pedido ${pedidoSeleccionado.folio}`}
          onClick={() => setPedidoSeleccionado(null)}
          className="fixed inset-0 bg-[#0D0D0D]/55 backdrop-blur-[1px] z-50 flex items-center justify-center p-4 overscroll-contain"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#FEFEFE] border border-neutral-200 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden text-xs"
          >
            <div className="px-6 py-4 bg-[#F2F2F2]/60 border-b border-neutral-200 flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2.5">
                  <h3 className="text-base font-bold text-[#0D0D0D]">
                    {pedidoSeleccionado.folio}
                  </h3>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                      pedidoSeleccionado.estado === 'Hecho'
                        ? 'bg-emerald-50 text-emerald-700'
                        : pedidoSeleccionado.estado === 'Cancelado'
                        ? 'bg-rose-50 text-rose-600'
                        : 'bg-[#F2CA50]/25 text-[#0D0D0D]'
                    }`}
                  >
                    {pedidoSeleccionado.estado === 'Hecho'
                      ? 'Entregado'
                      : pedidoSeleccionado.estado === 'Disponible'
                      ? 'En preparación'
                      : pedidoSeleccionado.estado}
                  </span>
                </div>
                <p className="text-[11px] text-neutral-500 mt-0.5">
                  Cliente: <strong className="text-[#0D0D0D]">{pedidoSeleccionado.contacto}</strong> •{' '}
                  {new Date(pedidoSeleccionado.fecha_programada).toLocaleString('es-MX', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </p>
              </div>

              <button
                type="button"
                aria-label="Cerrar detalle del pedido"
                onClick={() => setPedidoSeleccionado(null)}
                className="text-neutral-400 hover:text-[#0D0D0D] text-base font-bold px-2 py-1 transition-colors"
              >
                ✕
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 flex-1">
              {cargandoDetalle && lineasPedidoSeleccionado.length === 0 ? (
                <SkeletonListaCompacta filas={4} />
              ) : lineasPedidoSeleccionado.length === 0 ? (
                <p className="text-center text-neutral-400 py-8">
                  Este pedido no tiene líneas de productos registradas.
                </p>
              ) : (
                <div className="border border-neutral-200 rounded-xl overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F2F2F2]/70 border-b border-neutral-200 text-neutral-600 font-semibold">
                      <tr>
                        <th className="py-2.5 px-3">Código</th>
                        <th className="py-2.5 px-3">Producto</th>
                        <th className="py-2.5 px-3 text-right">Pedido</th>
                        {pedidoSeleccionado.estado === 'Hecho' && (
                          <th className="py-2.5 px-3 text-right text-[#BF8B2A]">Entregado</th>
                        )}
                        <th className="py-2.5 px-3 text-right">Precio unit.</th>
                        <th className="py-2.5 px-3 text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {lineasPedidoSeleccionado.map((l) => {
                        const cantPedida = Number(l.demanda || 0);
                        const cantEntregada = Number(l.cantidad_real ?? l.demanda ?? 0);
                        const cantCalculo =
                          pedidoSeleccionado.estado === 'Hecho' ? cantEntregada : cantPedida;

                        const precioUnit =
                          Number(l.precio_unitario || 0) > 0
                            ? Number(l.precio_unitario)
                            : pedidoSeleccionado.tipo_cliente === 'EXTERNO'
                            ? Number(l.productos?.precio_otros || 0)
                            : Number(l.productos?.precio_est33 || 0);

                        return (
                          <tr key={l.id}>
                            <td className="py-2.5 px-3 font-mono text-[11px] text-neutral-500">
                              {l.productos?.codigo_barras || '-'}
                            </td>
                            <td className="py-2.5 px-3 font-medium text-[#0D0D0D]">
                              {l.productos?.nombre || 'Producto'}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-neutral-600">
                              {cantPedida} {l.productos?.unidad_medida}
                            </td>
                            {pedidoSeleccionado.estado === 'Hecho' && (
                              <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#BF8B2A]">
                                {cantEntregada} {l.productos?.unidad_medida}
                              </td>
                            )}
                            <td className="py-2.5 px-3 text-right tabular-nums text-neutral-600">
                              ${precioUnit.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums font-bold text-[#0D0D0D]">
                              ${(cantCalculo * precioUnit).toFixed(2)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {pedidoSeleccionado.nota && (
                <div className="bg-[#F2CA50]/20 border border-[#BF8B2A]/40 rounded-xl p-3 text-[#0D0D0D]">
                  <strong>Notas del pedido:</strong> {pedidoSeleccionado.nota}
                </div>
              )}

              <div className="flex justify-end pt-2 border-t border-neutral-100">
                <div className="text-right">
                  <span className="text-neutral-500 mr-3">Total del pedido:</span>
                  <span className="text-base font-bold text-[#BF8B2A] tabular-nums">
                    ${totalDetalleModal.toFixed(2)}
                  </span>
                </div>
              </div>
            </div>

            <div className="px-6 py-3.5 bg-[#F2F2F2]/60 border-t border-neutral-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {lineasPedidoSeleccionado.length > 0 && (
                  <button
                    type="button"
                    onClick={repetirPedidoEnCarrito}
                    className="roal-btn-primary px-4 py-2 cursor-pointer"
                  >
                    ↻ Volver a pedir estos productos
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setPedidoSeleccionado(null)}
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

export default function PortalPedidosPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F2F2F2] p-6">
          <div className="max-w-7xl mx-auto roal-card p-5">
            <SkeletonListaCompacta filas={6} />
          </div>
        </div>
      }
    >
      <PortalPedidosContenido />
    </Suspense>
  );
}