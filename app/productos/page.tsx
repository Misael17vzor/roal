'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  finalizarCargaGlobal,
  guardarCache,
  iniciarCargaGlobal,
  invalidarCache,
  obtenerCache,
} from '../../lib/cache';
import { SkeletonFilasTabla } from '../../components/SkeletonTabla';
import {
  CATEGORIAS_ROBLES,
  UNIDADES_MEDIDA_ROBLES,
  inventarioService,
} from '../../services/stockService';
import { Perfil, Producto } from '../../types/stock';

const FORM_INICIAL = {
  codigo_barras: '',
  categoria: '01 INSUMOS',
  nombre: '',
  unidad_medida: 'Pza',
  proveedor: '',
  costo: '0',
  precio_est33: '0',
  precio_otros: '0',
  stock_minimo: '0',
  descripcion: '',
};

function ProductosContenido() {
  const router = useRouter();
  const [perfil, setPerfil] = useState<Perfil | null>(() => obtenerCache<Perfil>('perfil_actual'));
  const [productos, setProductos] = useState<Producto[]>(
    () => obtenerCache<Producto[]>('productos') || []
  );
  const [cargando, setCargando] = useState(
    () => !(obtenerCache<Producto[]>('productos') && obtenerCache<Perfil>('perfil_actual'))
  );
  const [guardando, setGuardando] = useState(false);

  const esAdmin = perfil?.rol === 'admin';
  const esStaff = perfil?.rol === 'admin' || perfil?.rol === 'almacenista';

  const [vista, setVista] = useState<'lista' | 'ficha'>('lista');
  const [productoEditando, setProductoEditando] = useState<Producto | null>(null);
  const [tabFicha, setTabFicha] = useState<'general' | 'inventario'>('general');
  const [form, setForm] = useState(FORM_INICIAL);

  const [busqueda, setBusqueda] = useState('');
  const [filtroCategoria, setFiltroCategoria] = useState<string>('TODAS');
  const [filtroEstado, setFiltroEstado] = useState<
    'TODOS' | 'STOCK_BAJO' | 'CON_STOCK' | 'SIN_PRECIO'
  >('TODOS');
  const [agruparPorCategoria, setAgruparPorCategoria] = useState(true);
  const [gruposColapsados, setGruposColapsados] = useState<Record<string, boolean>>({});

  const cargarProductos = async () => {
    iniciarCargaGlobal();
    try {
      const [{ perfil: p }, data] = await Promise.all([
        inventarioService.obtenerSesionYPerfil(),
        inventarioService.listarProductos(),
      ]);
      setPerfil(p);
      setProductos(data);
      if (p) guardarCache('perfil_actual', p);
      guardarCache('productos', data);
    } catch (error) {
      console.error('Error al cargar productos:', error);
    } finally {
      setCargando(false);
      finalizarCargaGlobal();
    }
  };

  useEffect(() => {
    let cancelado = false;
    const sincronizar = async () => {
      iniciarCargaGlobal();
      try {
        const [{ perfil: p }, data] = await Promise.all([
          inventarioService.obtenerSesionYPerfil(),
          inventarioService.listarProductos(),
        ]);
        if (cancelado) return;
        setPerfil(p);
        setProductos(data);
        if (p) guardarCache('perfil_actual', p);
        guardarCache('productos', data);
      } catch (error) {
        console.error('Error al cargar productos:', error);
      } finally {
        if (!cancelado) setCargando(false);
        finalizarCargaGlobal();
      }
    };
    void sincronizar();
    return () => {
      cancelado = true;
    };
  }, []);

  const kpis = useMemo(() => {
    const categoriasActivas = new Set(productos.map((p) => p.categoria || '01 INSUMOS')).size;
    const bajoStock = productos.filter(
      (p) => Number(p.stock_actual || 0) <= Number(p.stock_minimo || 0)
    ).length;
    const conStock = productos.filter((p) => Number(p.stock_actual || 0) > 0).length;
    const valorInventario = productos.reduce(
      (acc, p) => acc + Math.max(0, Number(p.stock_actual || 0)) * Number(p.costo || 0),
      0
    );
    return { categoriasActivas, bajoStock, conStock, valorInventario };
  }, [productos]);

  const handleNuevo = () => {
    setProductoEditando(null);
    setForm(FORM_INICIAL);
    setTabFicha('general');
    setVista('ficha');
  };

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

    iniciarCargaGlobal();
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
        stock_minimo: parseFloat(form.stock_minimo) || 0,
        descripcion: form.descripcion.trim(),
        ...(esAdmin
          ? {
              costo: parseFloat(form.costo) || 0,
              precio_est33: precio33,
              precio_otros: precioExt,
              precio_venta: precio33,
            }
          : {}),
      };

      const { error } = await inventarioService.guardarProducto(payload, productoEditando?.id);

      if (error) {
        alert('Error al guardar producto: ' + error.message);
        return;
      }

      invalidarCache('productos', 'historial_precios');
      await cargarProductos();
      setVista('lista');
    } finally {
      setGuardando(false);
      finalizarCargaGlobal();
    }
  };

  const handleEliminar = async () => {
    if (!productoEditando || !esAdmin) return;
    if (!confirm(`¿Seguro que deseas eliminar "${productoEditando.nombre}"?`)) return;

    iniciarCargaGlobal();
    try {
      const { error } = await inventarioService.eliminarProducto(productoEditando.id);
      if (error) {
        alert('No se pudo eliminar (puede tener movimientos asociados): ' + error.message);
        return;
      }
      invalidarCache('productos', 'historial_precios');
      await cargarProductos();
      setVista('lista');
    } finally {
      finalizarCargaGlobal();
    }
  };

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

  const renderFilaProducto = (p: Producto) => {
    const stockActual = Number(p.stock_actual || 0);
    const stockMin = Number(p.stock_minimo || 0);
    const sinStock = stockActual <= 0;
    const bajoStock = !sinStock && stockActual <= stockMin;
    const precio33 = Number(p.precio_est33 ?? p.precio_venta ?? 0);
    const precioOtros = Number(p.precio_otros ?? p.precio_venta ?? 0);

    return (
      <tr
        key={p.id}
        tabIndex={0}
        onClick={() => handleEditarProducto(p)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleEditarProducto(p);
          }
        }}
        className="hover:bg-[#F2CA50]/10 cursor-pointer transition-colors"
      >
        <td className="py-3 px-4 font-mono text-[11px] text-neutral-500">{p.codigo_barras}</td>
        <td className="py-3 px-4 font-semibold text-[#0D0D0D]">{p.nombre}</td>
        {!agruparPorCategoria && (
          <td className="py-3 px-4">
            <span className="px-2.5 py-0.5 rounded-full bg-[#F2F2F2] text-neutral-700 text-[11px] font-medium">
              {p.categoria || 'Sin categoría'}
            </span>
          </td>
        )}
        <td className="py-3 px-4 text-neutral-500">{p.proveedor || '—'}</td>
        {esAdmin && (
          <td className="py-3 px-4 text-right tabular-nums text-neutral-600">
            ${Number(p.costo || 0).toFixed(2)}
          </td>
        )}
        <td className="py-3 px-4 text-right tabular-nums font-semibold text-[#0D0D0D]">
          ${precio33.toFixed(2)}
        </td>
        <td className="py-3 px-4 text-right tabular-nums text-neutral-600">
          ${precioOtros.toFixed(2)}
        </td>
        <td
          className={`py-3 px-4 text-right tabular-nums font-bold ${
            sinStock ? 'text-rose-600' : bajoStock ? 'text-[#BF8B2A]' : 'text-[#0D0D0D]'
          }`}
        >
          {stockActual.toFixed(2)}
        </td>
        <td className="py-3 px-4 text-right tabular-nums text-neutral-500">
          {stockMin.toFixed(2)}
        </td>
        <td className="py-3 px-4 text-neutral-500">{p.unidad_medida || 'Pza'}</td>
        <td className="py-3 px-4 text-right whitespace-nowrap">
          <span
            className={`text-[11px] font-semibold ${
              sinStock
                ? 'text-rose-500'
                : bajoStock
                ? 'text-[#BF8B2A]'
                : 'text-emerald-600'
            }`}
          >
            {sinStock ? 'Sin stock' : bajoStock ? 'Stock bajo' : 'En stock'}
          </span>
        </td>
      </tr>
    );
  };

  // =========================================================================
  // VISTA 2: FICHA DE PRODUCTO ESTILO SAAS MODERNO
  // =========================================================================
  if (!cargando && perfil && !esStaff) {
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

  if (vista === 'ficha') {
    return (
      <div className="min-h-screen bg-[#F2F2F2] text-[#0D0D0D]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setVista('lista')}
                className="text-xs font-semibold text-[#BF8B2A] hover:text-[#0D0D0D] inline-flex items-center gap-1"
              >
                ← Volver a Productos
              </button>
              <span className="text-neutral-300">|</span>
              <span className="text-xs text-neutral-500">
                {productoEditando ? `[${productoEditando.codigo_barras}]` : 'Nuevo producto'}
              </span>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={handleNuevo}
                className="border border-neutral-200 bg-[#FEFEFE] hover:bg-neutral-50 text-[#0D0D0D] font-medium px-3 py-2 rounded-xl"
              >
                + Nuevo
              </button>
              {productoEditando && esAdmin && (
                <button
                  type="button"
                  onClick={handleEliminar}
                  className="border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 px-3.5 py-2 rounded-xl font-semibold"
                >
                  Eliminar
                </button>
              )}
              <button
                type="button"
                onClick={() => setVista('lista')}
                className="border border-neutral-200 bg-[#FEFEFE] hover:bg-neutral-50 text-neutral-700 px-3.5 py-2 rounded-xl font-medium"
              >
                Descartar
              </button>
              <button
                type="submit"
                form="form-producto"
                disabled={guardando}
                className="roal-btn-primary px-5 py-2 cursor-pointer"
              >
                {guardando ? 'Guardando…' : 'Guardar producto'}
              </button>
            </div>
          </div>

          <form id="form-producto" onSubmit={handleGuardar} className="roal-card p-6 sm:p-7 space-y-6">
            <div>
              <label
                htmlFor="prod-nombre"
                className="block text-xs font-semibold text-neutral-600 mb-1.5"
              >
                Nombre del producto *
              </label>
              <input
                id="prod-nombre"
                type="text"
                required
                placeholder="Ej. Queso Mozzarella…"
                value={form.nombre}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                className="w-full text-xl sm:text-2xl font-bold text-[#0D0D0D] border border-neutral-200 rounded-xl px-4 py-2.5 bg-[#FEFEFE] focus-visible:border-[#BF8B2A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2CA50]/40"
              />
            </div>

            {!esAdmin && (
              <div className="bg-[#F2CA50]/20 border border-[#BF8B2A]/40 rounded-xl px-4 py-2.5 text-xs text-[#0D0D0D]">
                Modo Almacenista: solo un <strong>administrador</strong> puede modificar costos o tarifas de venta.
              </div>
            )}

            {/* Pestañas limpias subrayadas */}
            <div className="border-b border-neutral-200 flex gap-6 text-xs">
              <button
                type="button"
                onClick={() => setTabFicha('general')}
                className={`pb-2.5 font-semibold transition-colors border-b-2 -mb-px ${
                  tabFicha === 'general'
                    ? 'border-[#BF8B2A] text-[#0D0D0D]'
                    : 'border-transparent text-neutral-400 hover:text-neutral-700'
                }`}
              >
                Información general
              </button>
              <button
                type="button"
                onClick={() => setTabFicha('inventario')}
                className={`pb-2.5 font-semibold transition-colors border-b-2 -mb-px ${
                  tabFicha === 'inventario'
                    ? 'border-[#BF8B2A] text-[#0D0D0D]'
                    : 'border-transparent text-neutral-400 hover:text-neutral-700'
                }`}
              >
                Inventario y Abastecimiento
              </button>
            </div>

            {tabFicha === 'general' && (
              <div className="grid md:grid-cols-2 gap-6 text-xs">
                <div className="space-y-4">
                  <div>
                    <label
                      htmlFor="prod-categoria"
                      className="block font-semibold text-[#0D0D0D] mb-1.5"
                    >
                      Categoría
                    </label>
                    <select
                      id="prod-categoria"
                      value={form.categoria}
                      onChange={(e) => setForm({ ...form, categoria: e.target.value })}
                      className="w-full border border-neutral-200 rounded-xl px-3.5 py-2.5 bg-[#FEFEFE] text-[#0D0D0D] focus-visible:border-[#BF8B2A] focus-visible:outline-none"
                    >
                      {CATEGORIAS_ROBLES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="prod-codigo"
                      className="block font-semibold text-[#0D0D0D] mb-1.5"
                    >
                      Referencia / Código *
                    </label>
                    <input
                      id="prod-codigo"
                      type="text"
                      required
                      spellCheck={false}
                      placeholder="Ej. ROB-02-006…"
                      value={form.codigo_barras}
                      onChange={(e) => setForm({ ...form, codigo_barras: e.target.value })}
                      className="w-full border border-neutral-200 rounded-xl px-3.5 py-2.5 font-mono text-[#0D0D0D] focus-visible:border-[#BF8B2A] focus-visible:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="prod-unidad"
                      className="block font-semibold text-[#0D0D0D] mb-1.5"
                    >
                      Unidad de medida
                    </label>
                    <select
                      id="prod-unidad"
                      value={form.unidad_medida}
                      onChange={(e) => setForm({ ...form, unidad_medida: e.target.value })}
                      className="w-full border border-neutral-200 rounded-xl px-3.5 py-2.5 bg-[#FEFEFE] text-[#0D0D0D] focus-visible:border-[#BF8B2A] focus-visible:outline-none"
                    >
                      {UNIDADES_MEDIDA_ROBLES.map((unidad) => (
                        <option key={unidad} value={unidad}>
                          {unidad}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <label
                      htmlFor="prod-precio33"
                      className="block font-semibold text-[#0D0D0D] mb-1.5"
                    >
                      Precio Est. 33 ($)
                    </label>
                    <input
                      id="prod-precio33"
                      type="number"
                      step="0.01"
                      min="0"
                      disabled={!esAdmin}
                      readOnly={!esAdmin}
                      value={form.precio_est33}
                      onChange={(e) => setForm({ ...form, precio_est33: e.target.value })}
                      className={`w-full border border-neutral-200 rounded-xl px-3.5 py-2.5 font-semibold tabular-nums focus-visible:outline-none ${
                        esAdmin
                          ? 'bg-[#FEFEFE] text-[#0D0D0D] focus-visible:border-[#BF8B2A]'
                          : 'bg-[#F2F2F2] text-neutral-400 cursor-not-allowed'
                      }`}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="prod-precio-otros"
                      className="block font-semibold text-[#0D0D0D] mb-1.5"
                    >
                      Precio otros clientes ($)
                    </label>
                    <input
                      id="prod-precio-otros"
                      type="number"
                      step="0.01"
                      min="0"
                      disabled={!esAdmin}
                      readOnly={!esAdmin}
                      value={form.precio_otros}
                      onChange={(e) => setForm({ ...form, precio_otros: e.target.value })}
                      className={`w-full border border-neutral-200 rounded-xl px-3.5 py-2.5 tabular-nums focus-visible:outline-none ${
                        esAdmin
                          ? 'bg-[#FEFEFE] text-[#0D0D0D] focus-visible:border-[#BF8B2A]'
                          : 'bg-[#F2F2F2] text-neutral-400 cursor-not-allowed'
                      }`}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="prod-costo"
                      className="block font-semibold text-[#0D0D0D] mb-1.5"
                    >
                      Costo de compra ($)
                    </label>
                    <input
                      id="prod-costo"
                      type="number"
                      step="0.01"
                      min="0"
                      disabled={!esAdmin}
                      readOnly={!esAdmin}
                      value={form.costo}
                      onChange={(e) => setForm({ ...form, costo: e.target.value })}
                      className={`w-full border border-neutral-200 rounded-xl px-3.5 py-2.5 tabular-nums focus-visible:outline-none ${
                        esAdmin
                          ? 'bg-[#FEFEFE] text-[#0D0D0D] focus-visible:border-[#BF8B2A]'
                          : 'bg-[#F2F2F2] text-neutral-400 cursor-not-allowed'
                      }`}
                    />
                  </div>
                </div>
              </div>
            )}

            {tabFicha === 'inventario' && (
              <div className="space-y-4 text-xs">
                <div className="grid md:grid-cols-2 gap-6">
                  <div>
                    <label
                      htmlFor="prod-proveedor"
                      className="block font-semibold text-[#0D0D0D] mb-1.5"
                    >
                      Proveedor habitual
                    </label>
                    <input
                      id="prod-proveedor"
                      type="text"
                      placeholder="Nombre del proveedor…"
                      value={form.proveedor}
                      onChange={(e) => setForm({ ...form, proveedor: e.target.value })}
                      className="w-full border border-neutral-200 rounded-xl px-3.5 py-2.5 text-[#0D0D0D] focus-visible:border-[#BF8B2A] focus-visible:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="prod-stock-min"
                      className="block font-semibold text-[#0D0D0D] mb-1.5"
                    >
                      Stock mínimo
                    </label>
                    <input
                      id="prod-stock-min"
                      type="number"
                      step="0.01"
                      min="0"
                      value={form.stock_minimo}
                      onChange={(e) => setForm({ ...form, stock_minimo: e.target.value })}
                      className="w-full border border-neutral-200 rounded-xl px-3.5 py-2.5 tabular-nums text-[#0D0D0D] focus-visible:border-[#BF8B2A] focus-visible:outline-none"
                    />
                  </div>
                </div>

                <div className="bg-[#F8F8F6] border border-neutral-200 rounded-xl px-4 py-3 text-xs text-neutral-600 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Las existencias no se editan desde la ficha del producto; todo cambio de stock debe hacerse mediante <strong>Recepciones</strong> o <strong>Ajuste de inventario</strong> para registrar motivo y firma.
                  </span>
                  {esAdmin && (
                    <Link
                      href="/operaciones/ajustes"
                      className="font-semibold text-[#0D0D0D] underline decoration-[#BF8B2A] underline-offset-4 hover:text-[#BF8B2A] shrink-0"
                    >
                      Ir a Ajuste de inventario →
                    </Link>
                  )}
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="prod-desc"
                className="block text-[11px] font-bold uppercase tracking-wide text-neutral-500 mb-1.5"
              >
                Notas internas
              </label>
              <textarea
                id="prod-desc"
                rows={3}
                placeholder="Esta nota es solo para fines internos…"
                value={form.descripcion}
                onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
                className="w-full border border-neutral-200 rounded-xl p-3 text-xs text-[#0D0D0D] focus-visible:border-[#BF8B2A] focus-visible:outline-none"
              />
            </div>
          </form>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VISTA 1: LISTADO ESTILO STOCKS & INVENTORY
  // =========================================================================
  const totalColumnas = (esAdmin ? 10 : 9) + (agruparPorCategoria ? 0 : 1);

  return (
    <div className="min-h-screen bg-[#F2F2F2] text-[#0D0D0D]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Título y subtítulo */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-[#0D0D0D] tracking-tight">
              Catálogo e Inventario
            </h1>
            <p className="text-xs text-neutral-500 mt-0.5">
              Consulta existencias, tarifas, categorías y actualiza fichas de producto
            </p>
          </div>
          <span className="text-xs text-neutral-500 tabular-nums font-medium">
            {productosFiltrados.length} de {productos.length} productos
          </span>
        </div>

        {/* 4 Tarjetas KPI */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="roal-card p-5 flex items-center justify-between">
            <div>
              <div className="text-2xl font-extrabold text-[#0D0D0D] tabular-nums">
                {kpis.categoriasActivas}
              </div>
              <div className="text-xs text-neutral-500 mt-0.5">Categorías activas</div>
            </div>
            <div className="w-11 h-11 rounded-full bg-[#F2CA50]/25 text-[#BF8B2A] flex items-center justify-center">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M4 6h16M4 12h16M4 18h10" />
              </svg>
            </div>
          </div>

          <div className="roal-card p-5 flex items-center justify-between">
            <div>
              <div className="text-2xl font-extrabold text-[#0D0D0D] tabular-nums">
                {productos.length}
              </div>
              <div className="text-xs text-neutral-500 mt-0.5">Total productos</div>
            </div>
            <div className="w-11 h-11 rounded-full bg-[#0D0D0D]/8 text-[#0D0D0D] flex items-center justify-center">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10" />
              </svg>
            </div>
          </div>

          <div className="roal-card p-5 flex items-center justify-between">
            <div>
              <div className="text-2xl font-extrabold text-[#0D0D0D] tabular-nums">
                {esAdmin
                  ? `$${kpis.valorInventario.toLocaleString('es-MX', {
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 0,
                    })}`
                  : kpis.conStock}
              </div>
              <div className="text-xs text-neutral-500 mt-0.5">
                {esAdmin ? 'Valor de inventario (costo)' : 'Con existencias'}
              </div>
            </div>
            <div className="w-11 h-11 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8V7m0 9v1" />
              </svg>
            </div>
          </div>

          <div className="roal-card p-5 flex items-center justify-between">
            <div>
              <div className="text-2xl font-extrabold text-[#0D0D0D] tabular-nums">
                {kpis.bajoStock}
              </div>
              <div className="text-xs text-neutral-500 mt-0.5">Productos en stock bajo</div>
            </div>
            <div className="w-11 h-11 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
              </svg>
            </div>
          </div>
        </div>

        {/* Barra de acción + búsqueda + filtros */}
        <div className="roal-card p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-[#0D0D0D]">Lista de Stock y Productos</h2>
            <button
              type="button"
              onClick={handleNuevo}
              className="roal-btn-primary text-xs px-4 py-2 cursor-pointer"
            >
              + Nuevo producto
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="flex items-center border border-neutral-200 rounded-xl bg-[#FEFEFE] px-3 py-1.5 flex-1 min-w-[220px] max-w-md focus-within:border-[#BF8B2A] focus-within:ring-2 focus-within:ring-[#F2CA50]/30">
                <span aria-hidden="true" className="text-neutral-400 mr-2">🔍</span>
                <input
                  type="search"
                  name="busqueda_productos"
                  aria-label="Buscar productos por nombre, código o proveedor"
                  placeholder="Buscar por nombre, código ROB-… o proveedor…"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  className="w-full text-xs focus:outline-none text-[#0D0D0D]"
                />
                {busqueda && (
                  <button
                    type="button"
                    aria-label="Limpiar búsqueda"
                    onClick={() => setBusqueda('')}
                    className="text-neutral-400 hover:text-[#0D0D0D] ml-1"
                  >
                    ✕
                  </button>
                )}
              </div>

              <select
                aria-label="Filtrar productos por categoría"
                value={filtroCategoria}
                onChange={(e) => setFiltroCategoria(e.target.value)}
                className="border border-neutral-200 rounded-xl px-3 py-1.5 bg-[#FEFEFE] text-[#0D0D0D] focus-visible:outline-none focus-visible:border-[#BF8B2A]"
              >
                <option value="TODAS">Todas las categorías</option>
                {CATEGORIAS_ROBLES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <div className="flex items-center bg-[#F2F2F2] p-0.5 rounded-xl">
                {(
                  [
                    { id: 'TODOS', label: 'Todos' },
                    { id: 'STOCK_BAJO', label: 'Stock bajo' },
                    { id: 'CON_STOCK', label: 'Con existencias' },
                    { id: 'SIN_PRECIO', label: 'Sin precio' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFiltroEstado(f.id)}
                    className={`px-3 py-1 rounded-lg font-semibold transition-colors ${
                      filtroEstado === f.id
                        ? 'bg-[#0D0D0D] text-[#F2CA50] shadow-xs'
                        : 'text-neutral-600 hover:text-[#0D0D0D]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setAgruparPorCategoria(!agruparPorCategoria)}
              className={`px-3.5 py-1.5 rounded-xl border font-semibold flex items-center gap-1.5 transition-colors ${
                agruparPorCategoria
                  ? 'bg-[#F2CA50]/20 border-[#BF8B2A] text-[#0D0D0D]'
                  : 'bg-[#FEFEFE] border-neutral-200 text-neutral-600 hover:bg-[#F2F2F2]'
              }`}
            >
              <span aria-hidden="true">▤</span>
              <span>Agrupar por Categoría</span>
            </button>
          </div>
        </div>

        {/* Tabla principal */}
        <div className="roal-card overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-neutral-100 text-neutral-500 font-semibold">
                <th className="py-3.5 px-4">Código</th>
                <th className="py-3.5 px-4">Producto</th>
                {!agruparPorCategoria && <th className="py-3.5 px-4">Categoría</th>}
                <th className="py-3.5 px-4">Proveedor</th>
                {esAdmin && <th className="py-3.5 px-4 text-right">Costo</th>}
                <th className="py-3.5 px-4 text-right">Precio Est. 33</th>
                <th className="py-3.5 px-4 text-right">Precio otros</th>
                <th className="py-3.5 px-4 text-right">En stock</th>
                <th className="py-3.5 px-4 text-right">Mínimo</th>
                <th className="py-3.5 px-4">Unidad</th>
                <th className="py-3.5 px-4 text-right">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {cargando && productos.length === 0 ? (
                <SkeletonFilasTabla columnas={totalColumnas} filas={8} />
              ) : productosFiltrados.length === 0 ? (
                <tr>
                  <td colSpan={totalColumnas} className="p-8 text-center text-xs text-neutral-400">
                    No hay productos que coincidan con los filtros seleccionados.
                  </td>
                </tr>
              ) : agruparPorCategoria ? (
                categoriasOrdenadas.map((cat) => {
                  const items = gruposPorCategoria[cat];
                  const colapsado = Boolean(gruposColapsados[cat]);
                  return [
                    <tr
                      key={`group-${cat}`}
                      onClick={() => toggleGrupo(cat)}
                      className="bg-[#F2F2F2]/75 hover:bg-[#F2CA50]/15 cursor-pointer font-bold text-[#0D0D0D] select-none"
                    >
                      <td colSpan={totalColumnas} className="py-2.5 px-4">
                        <span className="inline-block w-4 text-[#BF8B2A]">
                          {colapsado ? '▶' : '▼'}
                        </span>
                        <span>{cat}</span>
                        <span className="ml-2 text-[11px] font-normal text-neutral-500 tabular-nums">
                          ({items.length} productos)
                        </span>
                      </td>
                    </tr>,
                    ...(!colapsado ? items.map(renderFilaProducto) : []),
                  ];
                })
              ) : (
                productosFiltrados.map(renderFilaProducto)
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default function ProductosPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F2F2F2] p-6">
          <div className="max-w-7xl mx-auto roal-card overflow-x-auto">
            <table className="w-full text-left text-xs">
              <tbody className="divide-y divide-neutral-100">
                <SkeletonFilasTabla columnas={9} filas={8} />
              </tbody>
            </table>
          </div>
        </div>
      }
    >
      <ProductosContenido />
    </Suspense>
  );
}
