'use client';

import { Suspense, useEffect, useState } from 'react';
import {
  finalizarCargaGlobal,
  guardarCache,
  iniciarCargaGlobal,
  invalidarCache,
  obtenerCache,
} from '../../lib/cache';
import type { RespuestaNotificacionWA } from '../../lib/whatsapp';
import { supabase } from '../../lib/supabase';
import { SkeletonFilasTabla } from '../../components/SkeletonTabla';
import { inventarioService } from '../../services/stockService';
import { Perfil, RolUsuario } from '../../types/stock';

interface EstadoWhatsAppConfig {
  configurado: boolean;
  apiVersion: string;
  phoneNumberId: string | null;
  destinatarios: { telefono: string; fuentes: string[] }[];
}

const ETIQUETAS_ROL: Record<RolUsuario, { label: string; badge: string; desc: string }> = {
  admin: {
    label: 'Administrador',
    badge: 'bg-[#0D0D0D] text-[#F2CA50]',
    desc: 'Control total, precios, costos, reportes y alta/edición de usuarios',
  },
  almacenista: {
    label: 'Almacenista',
    badge: 'bg-[#F2CA50]/30 text-[#0D0D0D]',
    desc: 'Recibir y entregar mercancía, inventario y operaciones',
  },
  estacion33: {
    label: 'Estación 33 (Sucursal)',
    badge: 'bg-amber-50 text-[#BF8B2A]',
    desc: 'Solo levantar pedidos con tarifa preferencial Estación 33',
  },
  comprador: {
    label: 'Comprador (Cliente externo)',
    badge: 'bg-[#F2F2F2] text-neutral-700',
    desc: 'Solo levantar pedidos con tarifa estándar',
  },
};

const FORM_VACIO = {
  nombre: '',
  usuario: '',
  email: '',
  telefono: '',
  password: '',
  rol: 'estacion33' as RolUsuario,
};

function ConfiguracionUsuariosContenido() {
  const [perfiles, setPerfiles] = useState<Perfil[]>(
    () => obtenerCache<Perfil[]>('perfiles') || []
  );
  const [perfilActual, setPerfilActual] = useState<Perfil | null>(
    () => obtenerCache<Perfil>('perfil_actual')
  );
  const [cargando, setCargando] = useState(
    () => !(obtenerCache<Perfil[]>('perfiles') && obtenerCache<Perfil>('perfil_actual'))
  );
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(null);

  // Si editandoId es null, el formulario crea; si tiene un UUID, edita ese usuario
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [form, setForm] = useState(FORM_VACIO);

  // Confirmación de eliminación
  const [usuarioAEliminar, setUsuarioAEliminar] = useState<Perfil | null>(null);
  const [eliminando, setEliminando] = useState(false);

  // Estado y pruebas de WhatsApp Cloud API
  const [estadoWA, setEstadoWA] = useState<EstadoWhatsAppConfig | null>(
    () => obtenerCache<EstadoWhatsAppConfig>('whatsapp_estado')
  );
  const [probandoWA, setProbandoWA] = useState(false);
  const [resultadoPruebaWA, setResultadoPruebaWA] = useState<RespuestaNotificacionWA | null>(null);

  const cargarEstadoWA = async () => {
    try {
      const res = await fetch('/api/whatsapp/notificar');
      const data = await res.json();
      if (res.ok && data.ok) {
        const estado: EstadoWhatsAppConfig = {
          configurado: Boolean(data.configurado),
          apiVersion: data.apiVersion || 'v25.0',
          phoneNumberId: data.phoneNumberId || null,
          destinatarios: data.destinatarios || [],
        };
        setEstadoWA(estado);
        guardarCache('whatsapp_estado', estado);
      }
    } catch {
      // Silencioso si no responde
    }
  };

  const probarWhatsApp = async (modoPrueba: 'text' | 'template') => {
    if (probandoWA) return;
    setProbandoWA(true);
    setResultadoPruebaWA(null);
    iniciarCargaGlobal();
    try {
      const res = await fetch('/api/whatsapp/notificar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ evento: 'PRUEBA', modoPrueba }),
      });
      const data: RespuestaNotificacionWA = await res.json();
      setResultadoPruebaWA(data);
    } catch {
      setResultadoPruebaWA({ ok: false, error: 'Error de red al probar WhatsApp' });
    } finally {
      setProbandoWA(false);
      finalizarCargaGlobal();
    }
  };

  const cargar = async () => {
    iniciarCargaGlobal();
    try {
      const [{ perfil }, lista] = await Promise.all([
        inventarioService.obtenerSesionYPerfil(),
        inventarioService.listarPerfiles(),
        cargarEstadoWA(),
      ]);
      setPerfilActual(perfil);
      setPerfiles(lista);
      if (perfil) guardarCache('perfil_actual', perfil);
      guardarCache('perfiles', lista);
    } finally {
      setCargando(false);
      finalizarCargaGlobal();
    }
  };

  useEffect(() => {
    void cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const seleccionarParaEditar = (u: Perfil) => {
    setMensaje(null);
    setUsuarioAEliminar(null);
    setEditandoId(u.id);
    setForm({
      nombre: u.nombre || '',
      usuario: u.usuario || '',
      email: u.email || '',
      telefono: u.telefono || '',
      password: '',
      rol: u.rol,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cancelarEdicion = () => {
    setEditandoId(null);
    setForm(FORM_VACIO);
    setMensaje(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMensaje(null);

    if (!editandoId && form.password.trim().length < 6) {
      setMensaje({ tipo: 'err', texto: 'La contraseña debe tener al menos 6 caracteres.' });
      return;
    }

    if (editandoId && form.password && form.password.trim().length < 6) {
      setMensaje({ tipo: 'err', texto: 'La nueva contraseña debe tener al menos 6 caracteres.' });
      return;
    }

    setGuardando(true);
    iniciarCargaGlobal();

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const esEdicion = Boolean(editandoId);
      const res = await fetch('/api/admin/usuarios', {
        method: esEdicion ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify(esEdicion ? { id: editandoId, ...form } : form),
      });
      const data = await res.json();

      if (!res.ok) {
        setMensaje({
          tipo: 'err',
          texto: data.error || (esEdicion ? 'Error al actualizar usuario.' : 'Error al registrar usuario.'),
        });
        return;
      }

      setMensaje({
        tipo: 'ok',
        texto: esEdicion
          ? `Datos de "${form.nombre}" actualizados correctamente.`
          : `Usuario "${form.nombre}" creado correctamente con rol ${ETIQUETAS_ROL[form.rol].label}.`,
      });

      setEditandoId(null);
      setForm(FORM_VACIO);
      invalidarCache('perfiles', 'whatsapp_estado');
      await cargar();
    } catch {
      setMensaje({ tipo: 'err', texto: 'Error de red al guardar los datos del usuario.' });
    } finally {
      setGuardando(false);
      finalizarCargaGlobal();
    }
  };

  const confirmarEliminacion = async () => {
    if (!usuarioAEliminar || eliminando) return;

    setEliminando(true);
    setMensaje(null);
    iniciarCargaGlobal();

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const res = await fetch(`/api/admin/usuarios?id=${encodeURIComponent(usuarioAEliminar.id)}`, {
        method: 'DELETE',
        headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : undefined,
      });
      const data = await res.json();

      if (!res.ok) {
        setMensaje({ tipo: 'err', texto: data.error || 'No se pudo eliminar el usuario.' });
        return;
      }

      if (editandoId === usuarioAEliminar.id) {
        setEditandoId(null);
        setForm(FORM_VACIO);
      }

      setMensaje({
        tipo: 'ok',
        texto: `Usuario "${usuarioAEliminar.nombre}" eliminado del sistema.`,
      });
      setUsuarioAEliminar(null);
      invalidarCache('perfiles', 'whatsapp_estado');
      await cargar();
    } catch {
      setMensaje({ tipo: 'err', texto: 'Error de red al eliminar usuario.' });
    } finally {
      setEliminando(false);
      finalizarCargaGlobal();
    }
  };

  if (!cargando && perfilActual?.rol !== 'admin') {
    return (
      <div className="p-6 text-xs text-red-600 font-semibold">
        Acceso restringido. Solo los administradores pueden gestionar usuarios.
      </div>
    );
  }

  const infoRolActual = ETIQUETAS_ROL[form.rol] || ETIQUETAS_ROL.comprador;

  return (
    <div className="min-h-screen bg-[#F2F2F2] text-[#0D0D0D]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-[#0D0D0D] tracking-tight">
              Configuración y Usuarios
            </h1>
            <p className="text-xs text-neutral-500 mt-0.5">
              Administra cuentas, permisos por rol y alertas de WhatsApp Cloud API
            </p>
          </div>
          <span className="text-xs text-neutral-500 tabular-nums font-medium">
            {perfiles.length} usuarios registrados
          </span>
        </div>

        {mensaje && (
          <div
            role="status"
            aria-live="polite"
            className={`p-3.5 rounded-2xl text-xs border ${
              mensaje.tipo === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            {mensaje.texto}
          </div>
        )}

        {/* FORMULARIO UNIFICADO */}
        <div
          className={`roal-card p-6 transition-colors ${
            editandoId ? 'ring-2 ring-[#BF8B2A]/50 bg-[#F2CA50]/5' : ''
          }`}
        >
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-[#0D0D0D]">
              {editandoId
                ? `Editando usuario: ${form.nombre || form.email}`
                : 'Dar de alta nuevo usuario'}
            </h2>

            {editandoId && (
              <button
                type="button"
                onClick={cancelarEdicion}
                className="text-xs text-[#BF8B2A] hover:text-[#0D0D0D] font-semibold underline"
              >
                + Volver a modo crear nuevo
              </button>
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            autoComplete="off"
            className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs"
          >
            <div>
              <label htmlFor="cfg-nombre" className="block font-semibold text-slate-700 mb-1">
                Nombre completo / Sucursal *
              </label>
              <input
                id="cfg-nombre"
                type="text"
                required
                autoComplete="off"
                placeholder="Ej. Estación 33 Pino Suárez…"
                value={form.nombre}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                className="w-full border border-slate-300 bg-white rounded-xs px-2.5 py-1.5 focus-visible:border-[#017E84] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#017E84]"
              />
            </div>

            <div>
              <label htmlFor="cfg-usuario" className="block font-semibold text-slate-700 mb-1">
                Usuario (Alias) *
              </label>
              <input
                id="cfg-usuario"
                type="text"
                required
                name="alias_usuario_roal"
                autoComplete="off"
                spellCheck={false}
                placeholder="Ej. est33_pinosuarez…"
                value={form.usuario}
                onChange={(e) => setForm({ ...form, usuario: e.target.value })}
                className="w-full border border-slate-300 bg-white rounded-xs px-2.5 py-1.5 font-mono focus-visible:border-[#017E84] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#017E84]"
              />
            </div>

            <div>
              <label htmlFor="cfg-rol" className="block font-semibold text-slate-700 mb-1">
                Tipo de usuario / Permisos *
              </label>
              <select
                id="cfg-rol"
                value={form.rol}
                onChange={(e) => setForm({ ...form, rol: e.target.value as RolUsuario })}
                className="w-full border border-slate-300 rounded-xs px-2.5 py-1.5 bg-white font-semibold text-slate-800 focus-visible:border-[#017E84] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#017E84]"
              >
                <option value="estacion33">Estación 33 (Tarifa Est. 33 - Solo pedidos)</option>
                <option value="comprador">Comprador normal (Tarifa estándar - Solo pedidos)</option>
                <option value="almacenista">Almacenista (Recibir y entregar mercancía)</option>
                <option value="admin">Administrador (Control total)</option>
              </select>
            </div>

            <div>
              <label htmlFor="cfg-email" className="block font-semibold text-slate-700 mb-1">
                Correo electrónico (para iniciar sesión) *
              </label>
              <input
                id="cfg-email"
                type="email"
                required
                name="correo_usuario_roal"
                autoComplete="off"
                spellCheck={false}
                placeholder="sucursal@estacion33.com…"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full border border-slate-300 bg-white rounded-xs px-2.5 py-1.5 focus-visible:border-[#017E84] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#017E84]"
              />
            </div>

            <div>
              <label htmlFor="cfg-telefono" className="block font-semibold text-slate-700 mb-1">
                Teléfono WhatsApp (10 dígitos) *
              </label>
              <input
                id="cfg-telefono"
                type="tel"
                inputMode="tel"
                required
                autoComplete="off"
                placeholder="6181234567"
                value={form.telefono}
                onChange={(e) => setForm({ ...form, telefono: e.target.value })}
                className="w-full border border-slate-300 bg-white rounded-xs px-2.5 py-1.5 focus-visible:border-[#017E84] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#017E84]"
              />
            </div>

            <div>
              <label htmlFor="cfg-password" className="block font-semibold text-slate-700 mb-1">
                {editandoId ? 'Nueva contraseña (opcional)' : 'Contraseña *'}
              </label>
              <input
                id="cfg-password"
                type="password"
                required={!editandoId}
                autoComplete="new-password"
                placeholder={
                  editandoId ? 'Dejar vacío para conservar actual' : 'Mínimo 6 caracteres'
                }
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="w-full border border-slate-300 bg-white rounded-xs px-2.5 py-1.5 focus-visible:border-[#017E84] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#017E84]"
              />
            </div>

            <div className="md:col-span-3 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
              <span className="text-[11px] text-slate-500">
                Permiso seleccionado: <strong>{infoRolActual.desc}</strong>
              </span>

              <div className="flex items-center gap-2">
                {editandoId && (
                  <button
                    type="button"
                    onClick={cancelarEdicion}
                    className="border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold px-4 py-2 rounded-xs"
                  >
                    Cancelar
                  </button>
                )}

                <button
                  type="submit"
                  disabled={guardando}
                  className="roal-btn-primary px-5 py-2 cursor-pointer"
                >
                  {guardando
                    ? 'Guardando…'
                    : editandoId
                    ? 'Guardar cambios'
                    : '+ Crear usuario'}
                </button>
              </div>
            </div>
          </form>
        </div>

        {/* ALERTA DE CONFIRMACIÓN PARA ELIMINAR */}
        {usuarioAEliminar && (
          <div className="bg-red-50 border-2 border-red-400 rounded-xs p-4 flex flex-wrap items-center justify-between gap-3 text-xs shadow-sm">
            <div>
              <p className="font-bold text-red-800">
                ¿Eliminar definitivamente al usuario &quot;{usuarioAEliminar.nombre}&quot; ({usuarioAEliminar.email})?
              </p>
              <p className="text-red-700 mt-0.5">
                Esta acción revocará su acceso al sistema de inmediato y no se puede deshacer.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={eliminando}
                onClick={() => setUsuarioAEliminar(null)}
                className="border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold px-3 py-1.5 rounded-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={eliminando}
                onClick={confirmarEliminacion}
                className="bg-red-600 hover:bg-red-700 text-white font-semibold px-3.5 py-1.5 rounded-xs disabled:opacity-60"
              >
                {eliminando ? 'Eliminando…' : 'Sí, eliminar usuario'}
              </button>
            </div>
          </div>
        )}

        {/* TABLA DE USUARIOS */}
        <div className="roal-card overflow-x-auto">
          <div className="px-4 py-2.5 bg-[#F2F2F2]/60 border-b border-neutral-100 text-[11px] text-neutral-500">
            Haz clic sobre cualquier fila para cargar y editar los datos del usuario en el formulario superior.
          </div>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-neutral-100 text-neutral-500 font-semibold">
                <th className="py-3 px-4">Nombre / Sucursal</th>
                <th className="py-3 px-4">Usuario</th>
                <th className="py-3 px-4">Correo</th>
                <th className="py-3 px-4">Teléfono</th>
                <th className="py-3 px-4">Rol asignado</th>
                <th className="py-3 px-4 text-right w-16">Eliminar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {cargando && perfiles.length === 0 ? (
                <SkeletonFilasTabla columnas={6} filas={8} />
              ) : (
                perfiles.map((u) => {
                const infoRol = ETIQUETAS_ROL[u.rol] || ETIQUETAS_ROL.comprador;
                const seleccionado = editandoId === u.id;
                const esMiCuenta = perfilActual?.id === u.id;

                return (
                  <tr
                    key={u.id}
                    onClick={() => seleccionarParaEditar(u)}
                    title="Clic para editar este usuario"
                    className={`cursor-pointer transition ${
                      seleccionado ? 'bg-amber-100/70 font-medium' : 'hover:bg-teal-50/50'
                    }`}
                  >
                    <td className="py-2.5 px-3 font-semibold text-slate-800">
                      {u.nombre}
                      {esMiCuenta && (
                        <span className="ml-2 text-[10px] bg-slate-200 text-slate-700 px-1.5 py-0.5 rounded-xs">
                          Tú
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-600">{u.usuario || '-'}</td>
                    <td className="py-2.5 px-3 text-slate-600">{u.email}</td>
                    <td className="py-2.5 px-3 text-slate-600">{u.telefono || '-'}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-xs text-[11px] font-semibold ${infoRol.badge}`}
                      >
                        {infoRol.label}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {!esMiCuenta && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setUsuarioAEliminar(u);
                          }}
                          aria-label={`Eliminar a ${u.nombre}`}
                          title={`Eliminar a ${u.nombre}`}
                          className="text-slate-400 hover:text-red-600 p-1 rounded transition-colors"
                        >
                          <span aria-hidden="true">🗑</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
              )}
            </tbody>
          </table>
        </div>

        {/* PANEL DE NOTIFICACIONES WHATSAPP (META CLOUD API) */}
        <div className="roal-card p-6 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-3">
            <div>
              <h2 className="text-sm font-bold text-[#0D0D0D]">
                Notificaciones WhatsApp (Meta Cloud API)
              </h2>
              <p className="text-[11px] text-neutral-500 mt-0.5">
                Se envía automáticamente a todos los Administradores y Almacenistas registrados más los números de respaldo en <code>.env.local</code>.
              </p>
            </div>
            <span
              className={`px-3 py-1 rounded-full text-[11px] font-semibold ${
                estadoWA?.configurado
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-[#F2CA50]/25 text-[#0D0D0D]'
              }`}
            >
              {estadoWA?.configurado
                ? `Conectado (${estadoWA.apiVersion})`
                : 'Sin credenciales Meta'}
            </span>
          </div>

          <div>
            <div className="font-semibold text-[#0D0D0D] mb-2">
              Destinatarios activos ({estadoWA?.destinatarios.length ?? 0}):
            </div>
            {!estadoWA || estadoWA.destinatarios.length === 0 ? (
              <p className="text-neutral-400">
                No hay teléfonos de administradores o almacenistas configurados aún.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {estadoWA.destinatarios.map((d) => (
                  <div
                    key={d.telefono}
                    className="border border-neutral-200 bg-[#F2F2F2]/70 rounded-xl px-3 py-1.5"
                  >
                    <span className="font-mono font-bold text-[#0D0D0D]">{d.telefono}</span>
                    <span className="text-neutral-500 ml-1.5">({d.fuentes.join(', ')})</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={probandoWA || !estadoWA?.configurado}
              onClick={() => probarWhatsApp('template')}
              className="roal-btn-primary px-4 py-2 cursor-pointer"
            >
              {probandoWA ? 'Enviando…' : 'Probar plantilla (hello_world)'}
            </button>
            <button
              type="button"
              disabled={probandoWA || !estadoWA?.configurado}
              onClick={() => probarWhatsApp('text')}
              className="border border-[#0D0D0D] bg-[#0D0D0D] hover:bg-neutral-800 text-[#F2CA50] font-semibold px-4 py-2 rounded-xl disabled:opacity-50"
            >
              {probandoWA ? 'Enviando…' : 'Probar mensaje de pedido (texto)'}
            </button>
            <span className="text-[11px] text-neutral-400">
              Nota: en modo pruebas de Meta, cada número debe estar en tu lista de destinatarios permitidos y haber respondido en las últimas 24 h para recibir mensajes de texto libre.
            </span>
          </div>

          {resultadoPruebaWA && (
            <div
              role="status"
              aria-live="polite"
              className={`p-3.5 rounded-xl border space-y-1.5 ${
                resultadoPruebaWA.ok && !resultadoPruebaWA.fallidos
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-[#F2CA50]/20 border-[#BF8B2A]/40 text-[#0D0D0D]'
              }`}
            >
              <div className="font-semibold">
                Enviados: {resultadoPruebaWA.enviados ?? 0} | Fallidos:{' '}
                {resultadoPruebaWA.fallidos ?? 0}
                {resultadoPruebaWA.error ? ` — ${resultadoPruebaWA.error}` : ''}
              </div>
              {resultadoPruebaWA.resultados && resultadoPruebaWA.resultados.length > 0 && (
                <ul className="space-y-1 text-[11px]">
                  {resultadoPruebaWA.resultados.map((r) => (
                    <li key={r.telefono} className="font-mono">
                      {r.ok ? '✅' : '❌'} {r.telefono}:{' '}
                      {r.ok
                        ? `Enviado (ID: ${r.messageId || 'ok'})`
                        : `${r.error || 'Error'}${r.errorCode ? ` [code ${r.errorCode}]` : ''}`}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ConfiguracionUsuariosPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#f9fafb] text-[#374151]">
          <div className="bg-white border-b border-slate-200 px-4 py-2.5">
            <h1 className="text-sm font-semibold text-slate-800">
              Configuración / Administración de Usuarios
            </h1>
          </div>
          <div className="p-4 max-w-6xl mx-auto">
            <div className="bg-white border border-slate-200 rounded-xs overflow-x-auto shadow-2xs">
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-slate-100">
                  <SkeletonFilasTabla columnas={6} filas={8} />
                </tbody>
              </table>
            </div>
          </div>
        </div>
      }
    >
      <ConfiguracionUsuariosContenido />
    </Suspense>
  );
}