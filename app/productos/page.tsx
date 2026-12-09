'use client';

import { useEffect, useState } from 'react';
import {
  CATEGORIAS_ROBLES,
  UNIDADES_MEDIDA_ROBLES,
  inventarioService,
} from '../../services/stockService';
import { Producto } from '../../types/stock';

const FORM_INICIAL = {
  codigo_barras: '',
  categoria: '01 INSUMOS',
  nombre: '',
  unidad_medida: 'Pza',
  proveedor: '',
  costo: '0',
  precio_est33: '0',
  precio_otros: '0',
  stock_actual: '0',
  stock_minimo: '0',
  descripcion: '',
};

export default function ProductosPage() {
  const [productos, setProductos] = useState<Producto[]>([]);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);

  // Vista: 'lista' o 'ficha' (crear / editar)
  const [vista, setVista] = useState<'lista' | 'ficha'>('lista');
  const [productoEditando, setProductoEditando] = useState<Producto | null>(null);
  const [tabFicha, setTabFicha] = useState<'general' | 'inventario'>('general');
  const [form, setForm] = useState(FORM_INICIAL);

  // Controles de búsqueda, filtro y agrupación
  const [busqueda, setBusqueda] = useState('');
  const [filtroCategoria, setFiltroCategoria] = useState<string>('TODAS');
  const [filtroEstado, setFiltroEstado] = useState<'TODOS' | 'STOCK_BAJO' | 'CON_STOCK' | 'SIN_PRECIO'>('TODOS');
  const [agruparPorCategoria, setAgruparPorCategoria] = useState(true);
  const [gruposColapsados, setGruposColapsados] = useState<Record<string, boolean>>({});

  const cargarProductos = async () => {
    try {
      setCargando(true);
      const data = await inventarioService.listarProductos();
      setProductos(data);
    } catch (error) {
      console.error('Error al cargar productos:', error);
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    cargarProductos();
  }, []);

  // Abrir ficha para crear nuevo producto
  const handleNuevo = () => {
    setProductoEditando(null);
    setForm(FORM_INICIAL);
    setTabFicha('general');
    setVista('ficha');
  };

  // Abrir ficha para editar un producto existente
  const handleEditarProducto = (prod: Producto) => {
    const unidadValida = (UNIDADES_MEDIDA_ROBLES as readonly string[]).includes(prod.unidad_medida)
      ? prod.unidad_medida
      : 'Pza';

    setProductoEditando(prod);
    setForm({
      codigo_barras: prod.codigo_barras || '',
      categoria: prod.categoria || '01 INSUMOS',
      nombre: prod.nombre || '',
      unidad_medida: unidadValida,
      proveedor: prod.proveedor || '',
      costo: String(prod.costo ?? 0),
      precio_est33: String(prod.precio_est33 ?? prod.precio_venta ?? 0),
      precio_otros: String(prod.precio_otros ?? prod.precio_venta ?? 0),
      stock_actual: String(prod.stock_actual ?? 0),
      stock_minimo: String(prod.stock_minimo ?? 0),
      descripcion: prod.descripcion || '',
    });
    setTabFicha('general');
    setVista('ficha');
  };

  const handleGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.nombre.trim() || !form.codigo_barras.trim()) {
      alert('El código y el nombre del producto son obligatorios.');
      return;
    }

    try {
      setGuardando(true);
      const precio33 = parseFloat(form.precio_est33) || 0;
      const precioExt = parseFloat(form.precio_otros) || 0;

      const payload: Partial<Producto> = {
        codigo_barras: form.codigo_barras.trim(),
        categoria: form.categoria,
        nombre: form.nombre.trim(),
        unidad_medida: form.unidad_medida || 'Pza',
        proveedor: form.proveedor.trim(),
        costo: parseFloat(form.costo) || 0,
        precio_est33: precio33,
        precio_otros: precioExt,
        precio_venta: precio33,
        stock_actual: parseFloat(form.stock_actual) || 0,
        stock_minimo: parseFloat(form.stock_minimo) || 0,
        descripcion: form.descripcion.trim(),
      };

      const { error } = await inventarioService.guardarProducto(payload, productoEditando?.id);

      if (error) {
        alert('Error al guardar producto: ' + error.message);
        return;
      }

      await cargarProductos();
      setVista('lista');
    } finally {
      setGuardando(false);
    }
  };

  const handleEliminar = async () => {
    if (!productoEditando) return;
    if (!confirm(`¿Seguro que deseas eliminar "${productoEditando.nombre}"?`)) return;

    const { error } = await inventarioService.eliminarProducto(productoEditando.id);
    if (error) {
      alert('No se pudo eliminar (puede tener movimientos asociados): ' + error.message);
      return;
    }
    await cargarProductos();
    setVista('lista');
  };

  // Filtrado combinado
  const productosFiltrados = productos.filter((p) => {
    const q = busqueda.trim().toLowerCase();
    const coincideTexto =
      !q ||
      p.nombre.toLowerCase().includes(q) ||
      (p.codigo_barras || '').toLowerCase().includes(q) ||
      (p.categoria || '').toLowerCase().includes(q) ||
      (p.proveedor || '').toLowerCase().includes(q);

    const coincideCategoria =
      filtroCategoria === 'TODAS' || (p.categoria || 'Sin categoría') === filtroCategoria;

    const stockActual = Number(p.stock_actual || 0);
    const stockMin = Number(p.stock_minimo || 0);
    const precio33 = Number(p.precio_est33 ?? p.precio_venta ?? 0);

    let coincideEstado = true;
    if (filtroEstado === 'STOCK_BAJO') {
      coincideEstado = stockActual <= stockMin;
    } else if (filtroEstado === 'CON_STOCK') {
      coincideEstado = stockActual > 0;
    } else if (filtroEstado === 'SIN_PRECIO') {
      coincideEstado = precio33 <= 0;
    }

    return coincideTexto && coincideCategoria && coincideEstado;
  });

  // Agrupación por categoría
  const gruposPorCategoria = productosFiltrados.reduce<Record<string, Producto[]>>((acc, prod) => {
    const cat = prod.categoria || 'Sin categoría';
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(prod);
    return acc;
  }, {});

  const categoriasOrdenadas = Object.keys(gruposPorCategoria).sort((a, b) => a.localeCompare(b));

  const toggleGrupo = (cat: string) => {
    setGruposColapsados((prev) => ({ ...prev, [cat]: !prev[cat] }));
  };

  // Renderizado de fila individual de producto
  const renderFilaProducto = (p: Producto) => {
    const stockActual = Number(p.stock_actual || 0);
    const stockMin = Number(p.stock_minimo || 0);
    const bajoStock = stockActual <= stockMin;
    const precio33 = Number(p.precio_est33 ?? p.precio_venta ?? 0);
    const precioOtros = Number(p.precio_otros ?? p.precio_venta ?? 0);

    return (
      <tr
        key={p.id}
        onClick={() => handleEditarProducto(p)}
        className="hover:bg-teal-50/40 cursor-pointer transition-colors"
      >
        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">{p.codigo_barras}</td>
        <td className="py-2.5 px-3 font-medium text-slate-800">{p.nombre}</td>
        {!agruparPorCategoria && (
          <td className="py-2.5 px-3">
            <span className="px-2 py-0.5 rounded-xs bg-slate-100 text-slate-600 text-[11px]">
              {p.categoria || 'Sin categoría'}
            </span>
          </td>
        )}
        <td className="py-2.5 px-3 text-slate-500">{p.proveedor || '-'}</td>
        <td className="py-2.5 px-3 text-right text-slate-600">
          ${Number(p.costo || 0).toFixed(2)}
        </td>
        <td className="py-2.5 px-3 text-right font-medium text-slate-800">
          ${precio33.toFixed(2)}
        </td>
        <td className="py-2.5 px-3 text-right text-slate-600">${precioOtros.toFixed(2)}</td>
        <td
          className={`py-2.5 px-3 text-right font-semibold ${
            bajoStock ? 'text-red-600' : 'text-slate-800'
          }`}
        >
          {stockActual.toFixed(2)}
        </td>
        <td className="py-2.5 px-3 text-right text-slate-500">{stockMin.toFixed(2)}</td>
        <td className="py-2.5 px-3 text-slate-500">{p.unidad_medida || 'Pza'}</td>
      </tr>
    );
  };

  // =========================================================================
  // VISTA 2: FICHA DE PRODUCTO (CREAR / MODIFICAR) ESTILO ODOO
  // =========================================================================
  if (vista === 'ficha') {
    return (
      <div className="min-h-screen bg-[#f9fafb] text-[#374151]">
        {/* Sub-barra superior */}
        <div className="bg-white border-b border-slate-200 px-4 py-2 flex items-center justify-between text-xs">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleNuevo}
              className="border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium px-2.5 py-1 rounded-xs"
            >
              Nuevo
            </button>
            <div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setVista('lista')}
                  className="text-[#017E84] hover:underline"
                >
                  Productos
                </button>
                <span className="text-slate-400">/</span>
                <span className="text-slate-600">
                  {productoEditando ? productoEditando.nombre : 'Nuevo producto'}
                </span>
              </div>
              <div className="font-semibold text-slate-800 text-sm">
                {productoEditando ? `[${productoEditando.codigo_barras}] ${productoEditando.nombre}` : 'Nuevo'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {productoEditando && (
              <button
                type="button"
                onClick={handleEliminar}
                className="border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 px-3 py-1.5 rounded-xs font-medium"
              >
                Eliminar
              </button>
            )}
            <button
              type="button"
              onClick={() => setVista('lista')}
              className="border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 px-3 py-1.5 rounded-xs font-medium"
            >
              Descartar
            </button>
            <button
              type="submit"
              form="form-producto"
              disabled={guardando}
              className="bg-[#714B67] hover:bg-[#5d3d54] text-white px-4 py-1.5 rounded-xs font-semibold"
            >
              {guardando ? 'Guardando...' : 'Guardar'}
            </button>
          </div>
        </div>

        {/* Hoja blanca del producto */}
        <div className="p-4 max-w-5xl mx-auto">
          <form
            id="form-producto"
            onSubmit={handleGuardar}
            className="bg-white border border-slate-200 rounded-xs shadow-2xs p-6 space-y-6"
          >
            {/* Cabecera con título grande estilo Odoo */}
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Producto</label>
              <input
                type="text"
                required
                placeholder="Ej. Queso Mozzarella"
                value={form.nombre}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                className="w-full text-2xl font-semibold text-slate-800 border-b border-slate-300 focus:border-[#017E84] focus:outline-none pb-1"
              />
            </div>

            {/* Pestañas */}
            <div className="border-b border-slate-200 flex text-xs">
              <button
                type="button"
                onClick={() => setTabFicha('general')}
                className={`px-4 py-2 border-t border-x rounded-t-xs -mb-px ${
                  tabFicha === 'general'
                    ? 'bg-white border-slate-200 border-b-white font-semibold text-slate-800'
                    : 'bg-slate-50 border-transparent text-slate-600'
                }`}
              >
                Información general
              </button>
              <button
                type="button"
                onClick={() => setTabFicha('inventario')}
                className={`px-4 py-2 border-t border-x rounded-t-xs -mb-px ${
                  tabFicha === 'inventario'
                    ? 'bg-white border-slate-200 border-b-white font-semibold text-slate-800'
                    : 'bg-slate-50 border-transparent text-slate-600'
                }`}
              >
                Inventario y Abastecimiento
              </button>
            </div>

            {tabFicha === 'general' && (
              <div className="grid md:grid-cols-2 gap-x-12 gap-y-4 text-xs">
                {/* Columna Izquierda */}
                <div className="space-y-4">
                  <div className="grid grid-cols-3 items-center">
                    <label className="font-semibold text-slate-700">Categoría</label>
                    <select
                      value={form.categoria}
                      onChange={(e) => setForm({ ...form, categoria: e.target.value })}
                      className="col-span-2 border-b border-slate-300 py-1 bg-transparent text-slate-800 focus:border-[#017E84] focus:outline-none"
                    >
                      {CATEGORIAS_ROBLES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-3 items-center">
                    <label className="font-semibold text-slate-700">Referencia / Código</label>
                    <input
                      type="text"
                      required
                      placeholder="Ej. ROB-02-006"
                      value={form.codigo_barras}
                      onChange={(e) => setForm({ ...form, codigo_barras: e.target.value })}
                      className="col-span-2 border-b border-slate-300 py-1 font-mono text-slate-800 focus:border-[#017E84] focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-3 items-center">
                    <label className="font-semibold text-slate-700">Unidad de medida</label>
                    <select
                      value={form.unidad_medida}
                      onChange={(e) => setForm({ ...form, unidad_medida: e.target.value })}
                      className="col-span-2 border-b border-slate-300 py-1 bg-transparent text-slate-800 focus:border-[#017E84] focus:outline-none"
                    >
                      {UNIDADES_MEDIDA_ROBLES.map((unidad) => (
                        <option key={unidad} value={unidad}>
                          {unidad}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Columna Derecha (Precios y Costos) */}
                <div className="space-y-4">
                  <div className="grid grid-cols-3 items-center">
                    <label className="font-semibold text-slate-700">Precio Est. 33</label>
                    <div className="col-span-2 flex items-center border-b border-slate-300 focus-within:border-[#017E84]">
                      <span className="text-slate-400 mr-1">$</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={form.precio_est33}
                        onChange={(e) => setForm({ ...form, precio_est33: e.target.value })}
                        className="w-full py-1 text-slate-800 font-semibold focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 items-center">
                    <label className="font-semibold text-slate-700">Precio otros clientes</label>
                    <div className="col-span-2 flex items-center border-b border-slate-300 focus-within:border-[#017E84]">
                      <span className="text-slate-400 mr-1">$</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={form.precio_otros}
                        onChange={(e) => setForm({ ...form, precio_otros: e.target.value })}
                        className="w-full py-1 text-slate-800 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 items-center">
                    <label className="font-semibold text-slate-700">Costo de compra</label>
                    <div className="col-span-2 flex items-center border-b border-slate-300 focus-within:border-[#017E84]">
                      <span className="text-slate-400 mr-1">$</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={form.costo}
                        onChange={(e) => setForm({ ...form, costo: e.target.value })}
                        className="w-full py-1 text-slate-800 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {tabFicha === 'inventario' && (
              <div className="grid md:grid-cols-2 gap-x-12 gap-y-4 text-xs">
                <div className="space-y-4">
                  <div className="grid grid-cols-3 items-center">
                    <label className="font-semibold text-slate-700">Proveedor habitual</label>
                    <input
                      type="text"
                      placeholder="Nombre del proveedor"
                      value={form.proveedor}
                      onChange={(e) => setForm({ ...form, proveedor: e.target.value })}
                      className="col-span-2 border-b border-slate-300 py-1 text-slate-800 focus:border-[#017E84] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="grid grid-cols-3 items-center">
                    <label className="font-semibold text-slate-700">Stock a la mano</label>
                    <input
                      type="number"
                      step="0.01"
                      value={form.stock_actual}
                      onChange={(e) => setForm({ ...form, stock_actual: e.target.value })}
                      className="col-span-2 border-b border-slate-300 py-1 font-semibold text-slate-800 focus:border-[#017E84] focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-3 items-center">
                    <label className="font-semibold text-slate-700">Stock mínimo</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={form.stock_minimo}
                      onChange={(e) => setForm({ ...form, stock_minimo: e.target.value })}
                      className="col-span-2 border-b border-slate-300 py-1 text-slate-800 focus:border-[#017E84] focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Notas internas */}
            <div className="pt-2">
              <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                Notas internas
              </label>
              <textarea
                rows={3}
                placeholder="Esta nota es solo para fines internos..."
                value={form.descripcion}
                onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
                className="w-full border border-slate-200 rounded-xs p-2 text-xs text-slate-700 focus:border-[#017E84] focus:outline-none"
              />
            </div>
          </form>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VISTA 1: LISTADO DE PRODUCTOS CON BÚSQUEDA, FILTROS Y AGRUPACIÓN
  // =========================================================================
  return (
    <div className="min-h-screen bg-[#f9fafb] text-[#374151]">
      {/* Barra superior estilo Odoo */}
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            onClick={handleNuevo}
            className="bg-[#714B67] hover:bg-[#5d3d54] text-white text-xs font-semibold px-3 py-1.5 rounded-xs"
          >
            Nuevo
          </button>
          <h1 className="text-sm font-semibold text-slate-800">Productos</h1>
        </div>

        {/* Buscador central tipo Odoo */}
        <div className="flex-1 max-w-md">
          <div className="flex items-center border border-slate-300 rounded-xs bg-white px-2.5 py-1 focus-within:border-[#017E84]">
            <span className="text-slate-400 text-xs mr-2">🔍</span>
            <input
              type="text"
              placeholder="Buscar por nombre, código ROB-... o proveedor..."
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="w-full text-xs focus:outline-none text-slate-700"
            />
            {busqueda && (
              <button
                type="button"
                onClick={() => setBusqueda('')}
                className="text-slate-400 hover:text-slate-600 text-xs ml-1"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        <div className="text-xs text-slate-500">
          {productosFiltrados.length} de {productos.length}
        </div>
      </div>

      {/* Barra de Filtros y Agrupación */}
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {/* Selector de categoría */}
          <select
            value={filtroCategoria}
            onChange={(e) => setFiltroCategoria(e.target.value)}
            className="border border-slate-300 rounded-xs px-2.5 py-1 bg-white text-slate-700 focus:outline-none focus:border-[#017E84]"
          >
            <option value="TODAS">Todas las categorías</option>
            {CATEGORIAS_ROBLES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          {/* Filtros de estado de stock / precio */}
          <div className="flex items-center border border-slate-300 rounded-xs overflow-hidden">
            {(
              [
                { id: 'TODOS', label: 'Todos' },
                { id: 'STOCK_BAJO', label: 'Stock bajo' },
                { id: 'CON_STOCK', label: 'Con existencias' },
                { id: 'SIN_PRECIO', label: 'Sin precio' },
              ] as const
            ).map((f, idx) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFiltroEstado(f.id)}
                className={`px-2.5 py-1 font-medium transition ${
                  idx > 0 ? 'border-l border-slate-300' : ''
                } ${
                  filtroEstado === f.id
                    ? 'bg-[#017E84] text-white'
                    : 'bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Botón Agrupar por Categoría */}
        <button
          type="button"
          onClick={() => setAgruparPorCategoria(!agruparPorCategoria)}
          className={`px-3 py-1 rounded-xs border font-medium flex items-center gap-1.5 transition ${
            agruparPorCategoria
              ? 'bg-[#714B67]/10 border-[#714B67] text-[#714B67]'
              : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <span>▤</span>
          <span>Agrupar por Categoría</span>
        </button>
      </div>

      {/* Tabla principal */}
      <div className="p-4">
        <div className="bg-white border border-slate-200 rounded-xs overflow-x-auto shadow-2xs">
          {cargando ? (
            <div className="p-6 text-xs text-slate-500">Cargando catálogo de productos...</div>
          ) : productosFiltrados.length === 0 ? (
            <div className="p-6 text-xs text-slate-500">
              No hay productos que coincidan con los filtros seleccionados.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 font-semibold">
                  <th className="py-2.5 px-3">Referencia</th>
                  <th className="py-2.5 px-3">Nombre del producto</th>
                  {!agruparPorCategoria && <th className="py-2.5 px-3">Categoría</th>}
                  <th className="py-2.5 px-3">Proveedor</th>
                  <th className="py-2.5 px-3 text-right">Costo</th>
                  <th className="py-2.5 px-3 text-right">Precio Est. 33</th>
                  <th className="py-2.5 px-3 text-right">Precio otros</th>
                  <th className="py-2.5 px-3 text-right">A la mano</th>
                  <th className="py-2.5 px-3 text-right">Stock Mínimo</th>
                  <th className="py-2.5 px-3">Unidad</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {agruparPorCategoria
                  ? categoriasOrdenadas.map((cat) => {
                      const items = gruposPorCategoria[cat];
                      const colapsado = Boolean(gruposColapsados[cat]);
                      return [
                        <tr
                          key={`group-${cat}`}
                          onClick={() => toggleGrupo(cat)}
                          className="bg-slate-100/90 hover:bg-slate-200/70 cursor-pointer font-semibold text-slate-800 select-none"
                        >
                          <td colSpan={9} className="py-2 px-3">
                            <span className="inline-block w-4 text-slate-500">
                              {colapsado ? '▶' : '▼'}
                            </span>
                            <span>{cat}</span>
                            <span className="ml-2 text-[11px] font-normal text-slate-500">
                              ({items.length} productos)
                            </span>
                          </td>
                        </tr>,
                        ...(!colapsado ? items.map(renderFilaProducto) : []),
                      ];
                    })
                  : productosFiltrados.map(renderFilaProducto)}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}