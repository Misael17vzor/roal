'use client';

import { useEffect, useState } from 'react';
import { CATEGORIAS_ROBLES, inventarioService } from '../../services/stockService';
import { supabase } from '../../lib/supabase';
import { notificarPorWhatsApp } from '../../lib/whatsapp';
import { Perfil, Producto, Transferencia } from '../../types/stock';

interface ItemCarrito {
  producto: Producto;
  cantidad: number;
}

export default function PortalPedidosPage() {
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [misPedidos, setMisPedidos] = useState<Transferencia[]>([]);
  const [cargando, setCargando] = useState(true);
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
    setCargando(true);
    const [{ perfil: p }, prods] = await Promise.all([
      inventarioService.obtenerSesionYPerfil(),
      inventarioService.listarProductos(),
    ]);
    setPerfil(p);
    setProductos(prods);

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
        .limit(20);

      if (p.rol === 'estacion33' || p.rol === 'comprador') {
        query = query.eq('usuario_id', p.id);
      }

      const { data: pedidos } = await query;
      setMisPedidos((pedidos as Transferencia[]) || []);
    }
    setCargando(false);
  };

  useEffect(() => {
    const ahora = new Date();
    ahora.setMinutes(ahora.getMinutes() - ahora.getTimezoneOffset());
    setFechaEntrega(ahora.toISOString().slice(0, 16));
    cargarTodo();
  }, []);

  // Establece la cantidad exacta de un producto en el carrito (0 lo elimina)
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

    try {
      setEnviando(true);
      const existentes = await inventarioService.listarTransferencias('SALIDA');
      const folio = `WH/OUT/${String(existentes.length + 1).padStart(5, '0')}`;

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
          tipoClienteFinal === 'ESTACION_33' ? 'Tarifa Estación 33' : 'Tarifa Cliente Normal'
        }) por $${totalPedido.toFixed(2)}`,
        false
      );

      notificarPorWhatsApp({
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
      alert(`¡Pedido ${orden.folio} enviado al almacén con éxito!`);
      await cargarTodo();
    } finally {
      setEnviando(false);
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

  if (cargando) {
    return <div className="p-6 text-xs text-slate-500">Cargando catálogo de pedidos...</div>;
  }

  return (
    <div className="min-h-screen bg-[#f9fafb] text-[#374151]">
      <div className="bg-white border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div>
          <h1 className="text-sm font-bold text-slate-800">Levantar Pedido — Grupo Robles</h1>
          <p className="text-[11px] text-slate-500">
            Usuario activo: <strong>{perfil?.nombre}</strong> ({perfil?.rol})
          </p>
        </div>

        {esStaff ? (
          <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 p-2 rounded-xs">
            <span className="font-bold text-slate-700">Lista de precios a aplicar:</span>
            <div className="flex border border-slate-300 rounded-xs overflow-hidden">
              <button
                type="button"
                onClick={() => setTarifaSeleccionada('ESTACION_33')}
                className={`px-3 py-1 font-semibold transition ${
                  tarifaSeleccionada === 'ESTACION_33'
                    ? 'bg-amber-600 text-white'
                    : 'bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                Estación 33
              </button>
              <button
                type="button"
                onClick={() => setTarifaSeleccionada('EXTERNO')}
                className={`px-3 py-1 font-semibold border-l border-slate-300 transition ${
                  tarifaSeleccionada === 'EXTERNO'
                    ? 'bg-[#017E84] text-white'
                    : 'bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                Cliente Normal
              </button>
            </div>
          </div>
        ) : (
          <span className="px-2.5 py-1 rounded-xs bg-teal-50 border border-teal-200 font-semibold text-[#017E84]">
            {perfil?.rol === 'estacion33'
              ? 'Tarifa Preferencial Estación 33'
              : 'Tarifa Cliente Normal'}
          </span>
        )}
      </div>

      <div className="p-4 max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        {/* COLUMNA IZQUIERDA (2/3): Catálogo de productos */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xs p-4 shadow-2xs space-y-3">
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              placeholder="Buscar producto o código ROB-..."
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="flex-1 min-w-[200px] border border-slate-300 rounded-xs px-3 py-1.5 text-xs focus:border-[#017E84] focus:outline-none"
            />
            <select
              value={categoriaFiltro}
              onChange={(e) => setCategoriaFiltro(e.target.value)}
              className="border border-slate-300 rounded-xs px-2.5 py-1.5 text-xs bg-white focus:border-[#017E84] focus:outline-none"
            >
              <option value="TODAS">Todas las categorías</option>
              {CATEGORIAS_ROBLES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto max-h-[65vh] overflow-y-auto border border-slate-100 rounded-xs">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold z-10">
                <tr>
                  <th className="py-2 px-3">Código</th>
                  <th className="py-2 px-3">Producto</th>
                  <th className="py-2 px-3">Unidad</th>
                  {esAdmin && (
                    <>
                      <th className="py-2 px-3 text-right text-slate-400">Costo</th>
                      <th className="py-2 px-3 text-right text-amber-700">Est. 33</th>
                      <th className="py-2 px-3 text-right text-[#017E84]">Normal</th>
                    </>
                  )}
                  <th className="py-2 px-3 text-right bg-slate-100/80">Precio Aplicado</th>
                  <th className="py-2 px-3 text-center w-36">Cantidad a pedir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {productosVisibles.map((p) => {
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
                      className={`hover:bg-slate-50 ${cantidadActual > 0 ? 'bg-teal-50/40' : ''}`}
                    >
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-500">
                        {p.codigo_barras}
                      </td>
                      <td className="py-2 px-3 font-medium text-slate-800">{p.nombre}</td>
                      <td className="py-2 px-3 text-slate-500">{p.unidad_medida}</td>

                      {esAdmin && (
                        <>
                          <td className="py-2 px-3 text-right text-slate-400">
                            ${Number(p.costo || 0).toFixed(2)}
                          </td>
                          <td
                            className={`py-2 px-3 text-right ${
                              tarifaSeleccionada === 'ESTACION_33'
                                ? 'font-bold text-amber-700'
                                : 'text-slate-500'
                            }`}
                          >
                            ${Number(p.precio_est33 ?? p.precio_venta ?? 0).toFixed(2)}
                          </td>
                          <td
                            className={`py-2 px-3 text-right ${
                              tarifaSeleccionada === 'EXTERNO'
                                ? 'font-bold text-[#017E84]'
                                : 'text-slate-500'
                            }`}
                          >
                            ${Number(p.precio_otros ?? p.precio_venta ?? 0).toFixed(2)}
                          </td>
                        </>
                      )}

                      <td className="py-2 px-3 text-right font-bold text-slate-900 bg-slate-50/70">
                        ${precioActivo.toFixed(2)}
                      </td>

                      {/* Control directo: botón - / input numérico editable / botón + */}
                      <td className="py-1.5 px-3">
                        <div className="flex items-center justify-center">
                          <button
                            type="button"
                            disabled={cantidadActual <= 0}
                            onClick={() => fijarCantidadProducto(p, Math.max(0, cantidadActual - 1))}
                            title="Restar 1"
                            className="w-7 h-7 flex items-center justify-center border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 rounded-l-xs font-bold text-slate-700"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            placeholder="0"
                            value={valorInput}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => manejarCambioInput(p, e.target.value)}
                            onBlur={() => fijarCantidadProducto(p, cantidadActual)}
                            className={`w-16 h-7 border-y border-slate-300 text-center text-xs font-bold focus:outline-none focus:border-[#017E84] ${
                              cantidadActual > 0
                                ? 'bg-teal-50 text-[#017E84]'
                                : 'bg-white text-slate-700'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => fijarCantidadProducto(p, cantidadActual + 1)}
                            title="Sumar 1"
                            className="w-7 h-7 flex items-center justify-center border border-slate-300 bg-[#017E84] hover:bg-[#01656a] text-white rounded-r-xs font-bold"
                          >
                            +
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* COLUMNA DERECHA (1/3): Resumen del Pedido Actual */}
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xs p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h2 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                Pedido Actual ({carrito.length})
              </h2>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-xs ${
                  (esStaff ? tarifaSeleccionada === 'ESTACION_33' : perfil?.rol === 'estacion33')
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-teal-100 text-teal-800'
                }`}
              >
                {(esStaff ? tarifaSeleccionada === 'ESTACION_33' : perfil?.rol === 'estacion33')
                  ? 'TARIFA EST. 33'
                  : 'TARIFA NORMAL'}
              </span>
            </div>

            {esStaff && (
              <div className="space-y-2 bg-slate-50 p-2.5 rounded-xs border border-slate-200 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 mb-0.5">
                    Nombre del cliente / sucursal
                  </label>
                  <input
                    type="text"
                    placeholder={
                      tarifaSeleccionada === 'ESTACION_33'
                        ? 'Ej. Estación 33 Domingo Arrieta'
                        : 'Ej. Restaurante El Mirador'
                    }
                    value={nombreClienteManual}
                    onChange={(e) => setNombreClienteManual(e.target.value)}
                    className="w-full border border-slate-300 bg-white rounded-xs px-2 py-1"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-0.5">
                    Teléfono WhatsApp del cliente (opcional)
                  </label>
                  <input
                    type="tel"
                    placeholder="6181234567"
                    value={telefonoClienteManual}
                    onChange={(e) => setTelefonoClienteManual(e.target.value)}
                    className="w-full border border-slate-300 bg-white rounded-xs px-2 py-1"
                  />
                </div>
              </div>
            )}

            {carrito.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">
                Escribe la cantidad o usa +/- en la lista para armar el pedido.
              </p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {carrito.map((item) => {
                  const precioUnit = obtenerPrecioActivo(item.producto);
                  const valTexto =
                    inputsTexto[item.producto.id] !== undefined
                      ? inputsTexto[item.producto.id]
                      : String(item.cantidad);

                  return (
                    <div
                      key={item.producto.id}
                      className="flex items-center justify-between gap-2 text-xs border-b border-slate-100 pb-2"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold text-slate-800 truncate">
                          {item.producto.nombre}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          ${precioUnit.toFixed(2)} x {item.producto.unidad_medida} ={' '}
                          <strong className="text-slate-700">
                            ${(precioUnit * item.cantidad).toFixed(2)}
                          </strong>
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={valTexto}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => manejarCambioInput(item.producto, e.target.value)}
                          onBlur={() => fijarCantidadProducto(item.producto, item.cantidad)}
                          className="w-16 border border-slate-300 rounded-xs px-1.5 py-1 text-right font-semibold"
                        />
                        <button
                          type="button"
                          onClick={() => fijarCantidadProducto(item.producto, 0)}
                          title="Quitar del pedido"
                          className="text-slate-400 hover:text-red-600 px-1"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="space-y-2 pt-2 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Fecha y hora requerida de entrega
                </label>
                <input
                  type="datetime-local"
                  value={fechaEntrega}
                  onChange={(e) => setFechaEntrega(e.target.value)}
                  className="w-full border border-slate-300 rounded-xs px-2 py-1 text-xs"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Notas o indicaciones
                </label>
                <textarea
                  rows={2}
                  placeholder="Ej. Entregar antes de las 2:00 PM..."
                  value={notaPedido}
                  onChange={(e) => setNotaPedido(e.target.value)}
                  className="w-full border border-slate-300 rounded-xs p-2 text-xs"
                />
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-200 text-sm font-bold text-slate-800">
                <span>Total estimado:</span>
                <span className="text-[#017E84]">${totalPedido.toFixed(2)}</span>
              </div>

              <button
                type="button"
                disabled={carrito.length === 0 || enviando}
                onClick={handleConfirmarPedido}
                className="w-full bg-[#714B67] hover:bg-[#5d3d54] text-white font-semibold py-2 rounded-xs disabled:bg-slate-200 disabled:text-slate-400"
              >
                {enviando ? 'Enviando pedido...' : 'Confirmar Pedido y Notificar por WhatsApp'}
              </button>
            </div>
          </div>

          {/* Historial de pedidos recientes */}
          <div className="bg-white border border-slate-200 rounded-xs p-4 shadow-2xs space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 border-b border-slate-200 pb-2">
              {esStaff ? 'Últimos Pedidos Levantados' : 'Mis Pedidos Recientes'} ({misPedidos.length})
            </h3>
            {misPedidos.length === 0 ? (
              <p className="text-xs text-slate-400">Aún no hay pedidos registrados.</p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {misPedidos.map((ped) => (
                  <div
                    key={ped.id}
                    className="flex items-center justify-between text-xs border-b border-slate-100 pb-1.5"
                  >
                    <div>
                      <div className="font-semibold text-slate-800">
                        {ped.folio} — {ped.contacto}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {new Date(ped.fecha_programada).toLocaleDateString('es-MX')} •{' '}
                        {ped.tipo_cliente === 'ESTACION_33' ? 'Estación 33' : 'Cliente Normal'}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-xs text-[11px] font-semibold ${
                        ped.estado === 'Hecho'
                          ? 'bg-emerald-100 text-emerald-800'
                          : ped.estado === 'Cancelado'
                          ? 'bg-red-100 text-red-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {ped.estado === 'Hecho'
                        ? 'Entregado'
                        : ped.estado === 'Disponible'
                        ? 'En preparación'
                        : ped.estado}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}