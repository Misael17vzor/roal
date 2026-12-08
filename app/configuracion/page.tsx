'use client';

import { useEffect, useState } from 'react';
import { inventarioService } from '../../services/stockService';
import { Perfil, RolUsuario } from '../../types/stock';

const ETIQUETAS_ROL: Record<RolUsuario, { label: string; badge: string; desc: string }> = {
  admin: {
    label: 'Administrador',
    badge: 'bg-[#714B67] text-white',
    desc: 'Control total, precios, costos, reportes y alta de usuarios',
  },
  almacenista: {
    label: 'Almacenista',
    badge: 'bg-[#017E84] text-white',
    desc: 'Recibir y entregar mercancía, inventario y operaciones',
  },
  estacion33: {
    label: 'Estación 33 (Sucursal)',
    badge: 'bg-amber-600 text-white',
    desc: 'Solo levantar pedidos con tarifa preferencial Estación 33',
  },
  comprador: {
    label: 'Comprador (Cliente externo)',
    badge: 'bg-slate-700 text-white',
    desc: 'Solo levantar pedidos con tarifa estándar',
  },
};

export default function ConfiguracionUsuariosPage() {
  const [perfiles, setPerfiles] = useState<Perfil[]>([]);
  const [perfilActual, setPerfilActual] = useState<Perfil | null>(null);
  const [cargando, setCargando] = useState(true);
  const [creando, setCreando] = useState(false);
  const [mensaje, setMensaje] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(null);

  const [nuevoUsuario, setNuevoUsuario] = useState({
    nombre: '',
    usuario: '',
    email: '',
    telefono: '',
    password: '',
    rol: 'estacion33' as RolUsuario,
  });

  const cargar = async () => {
    setCargando(true);
    const [{ perfil }, lista] = await Promise.all([
      inventarioService.obtenerSesionYPerfil(),
      inventarioService.listarPerfiles(),
    ]);
    setPerfilActual(perfil);
    setPerfiles(lista);
    setCargando(false);
  };

  useEffect(() => {
    cargar();
  }, []);

  const handleCrearUsuario = async (e: React.FormEvent) => {
    e.preventDefault();
    setMensaje(null);
    setCreando(true);

    try {
      const res = await fetch('/api/admin/usuarios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nuevoUsuario),
      });
      const data = await res.json();

      if (!res.ok) {
        setMensaje({ tipo: 'err', texto: data.error || 'Error al registrar usuario.' });
        return;
      }

      setMensaje({
        tipo: 'ok',
        texto: `Usuario "${nuevoUsuario.nombre}" creado correctamente con rol ${ETIQUETAS_ROL[nuevoUsuario.rol].label}.`,
      });
      setNuevoUsuario({
        nombre: '',
        usuario: '',
        email: '',
        telefono: '',
        password: '',
        rol: 'estacion33',
      });
      await cargar();
    } catch {
      setMensaje({ tipo: 'err', texto: 'Error de red al crear usuario.' });
    } finally {
      setCreando(false);
    }
  };

  const handleCambiarRol = async (id: string, rol: RolUsuario) => {
    await inventarioService.actualizarRol(id, rol as 'admin' | 'almacenista');
    await cargar();
  };

  if (cargando) {
    return <div className="p-6 text-xs text-slate-500">Cargando configuración...</div>;
  }

  if (perfilActual?.rol !== 'admin') {
    return (
      <div className="p-6 text-xs text-red-600 font-semibold">
        Acceso restringido. Solo los administradores pueden gestionar usuarios.
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f9fafb] text-[#374151]">
      <div className="bg-white border-b border-slate-200 px-4 py-2.5 flex items-center justify-between">
        <h1 className="text-sm font-semibold text-slate-800">
          Configuración / Administración de Usuarios
        </h1>
        <span className="text-xs text-slate-500">{perfiles.length} usuarios registrados</span>
      </div>

      <div className="p-4 max-w-6xl mx-auto space-y-6">
        {/* Formulario de Alta de Usuario */}
        <div className="bg-white border border-slate-200 rounded-xs p-5 shadow-2xs">
          <h2 className="text-xs font-bold uppercase tracking-wide text-slate-700 mb-4">
            Dar de alta nuevo usuario
          </h2>

          {mensaje && (
            <div
              className={`mb-4 p-2.5 rounded-xs text-xs border ${
                mensaje.tipo === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {mensaje.texto}
            </div>
          )}

          <form onSubmit={handleCrearUsuario} className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Nombre completo / Sucursal *
              </label>
              <input
                type="text"
                required
                placeholder="Ej. Estación 33 Pino Suárez"
                value={nuevoUsuario.nombre}
                onChange={(e) => setNuevoUsuario({ ...nuevoUsuario, nombre: e.target.value })}
                className="w-full border border-slate-300 rounded-xs px-2.5 py-1.5 focus:border-[#017E84] focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Usuario (Alias) *
              </label>
              <input
                type="text"
                required
                placeholder="Ej. est33_pinosuarez"
                value={nuevoUsuario.usuario}
                onChange={(e) => setNuevoUsuario({ ...nuevoUsuario, usuario: e.target.value })}
                className="w-full border border-slate-300 rounded-xs px-2.5 py-1.5 font-mono focus:border-[#017E84] focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Tipo de usuario / Permisos *
              </label>
              <select
                value={nuevoUsuario.rol}
                onChange={(e) =>
                  setNuevoUsuario({ ...nuevoUsuario, rol: e.target.value as RolUsuario })
                }
                className="w-full border border-slate-300 rounded-xs px-2.5 py-1.5 bg-white font-semibold text-slate-800 focus:border-[#017E84] focus:outline-none"
              >
                <option value="estacion33">Estación 33 (Tarifa Est. 33 - Solo pedidos)</option>
                <option value="comprador">Comprador normal (Tarifa estándar - Solo pedidos)</option>
                <option value="almacenista">Almacenista (Recibir y entregar mercancía)</option>
                <option value="admin">Administrador (Control total)</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Correo electrónico (para iniciar sesión) *
              </label>
              <input
                type="email"
                required
                placeholder="sucursal@estacion33.com"
                value={nuevoUsuario.email}
                onChange={(e) => setNuevoUsuario({ ...nuevoUsuario, email: e.target.value })}
                className="w-full border border-slate-300 rounded-xs px-2.5 py-1.5 focus:border-[#017E84] focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Teléfono WhatsApp (10 dígitos) *
              </label>
              <input
                type="tel"
                required
                placeholder="6181234567"
                value={nuevoUsuario.telefono}
                onChange={(e) => setNuevoUsuario({ ...nuevoUsuario, telefono: e.target.value })}
                className="w-full border border-slate-300 rounded-xs px-2.5 py-1.5 focus:border-[#017E84] focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Contraseña *
              </label>
              <input
                type="password"
                required
                minLength={6}
                placeholder="Mínimo 6 caracteres"
                value={nuevoUsuario.password}
                onChange={(e) => setNuevoUsuario({ ...nuevoUsuario, password: e.target.value })}
                className="w-full border border-slate-300 rounded-xs px-2.5 py-1.5 focus:border-[#017E84] focus:outline-none"
              />
            </div>

            <div className="md:col-span-3 flex items-center justify-between pt-2 border-t border-slate-100">
              <span className="text-[11px] text-slate-500">
                Permiso seleccionado: <strong>{ETIQUETAS_ROL[nuevoUsuario.rol].desc}</strong>
              </span>
              <button
                type="submit"
                disabled={creando}
                className="bg-[#714B67] hover:bg-[#5d3d54] text-white font-semibold px-4 py-2 rounded-xs disabled:opacity-60"
              >
                {creando ? 'Registrando usuario...' : '+ Crear usuario'}
              </button>
            </div>
          </form>
        </div>

        {/* Tabla de Usuarios Existentes */}
        <div className="bg-white border border-slate-200 rounded-xs overflow-x-auto shadow-2xs">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 font-semibold">
                <th className="py-2.5 px-3">Nombre / Sucursal</th>
                <th className="py-2.5 px-3">Usuario</th>
                <th className="py-2.5 px-3">Correo</th>
                <th className="py-2.5 px-3">Teléfono</th>
                <th className="py-2.5 px-3">Rol asignado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {perfiles.map((u) => {
                const infoRol = ETIQUETAS_ROL[u.rol] || ETIQUETAS_ROL.comprador;
                return (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-semibold text-slate-800">{u.nombre}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-600">{u.usuario || '-'}</td>
                    <td className="py-2.5 px-3 text-slate-600">{u.email}</td>
                    <td className="py-2.5 px-3 text-slate-600">{u.telefono || '-'}</td>
                    <td className="py-2.5 px-3">
                      <select
                        value={u.rol}
                        onChange={(e) => handleCambiarRol(u.id, e.target.value as RolUsuario)}
                        className={`px-2 py-1 rounded-xs text-[11px] font-semibold focus:outline-none ${infoRol.badge}`}
                      >
                        <option value="admin" className="bg-white text-slate-800">
                          Administrador
                        </option>
                        <option value="almacenista" className="bg-white text-slate-800">
                          Almacenista
                        </option>
                        <option value="estacion33" className="bg-white text-slate-800">
                          Estación 33
                        </option>
                        <option value="comprador" className="bg-white text-slate-800">
                          Comprador normal
                        </option>
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
