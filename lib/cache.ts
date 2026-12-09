const cacheMemoria = new Map<string, unknown>();

let cargasActivas = 0;
const listenersCarga = new Set<(cargando: boolean) => void>();

function notificarCarga() {
  const activo = cargasActivas > 0;
  listenersCarga.forEach((cb) => cb(activo));
}

export function obtenerCache<T>(clave: string): T | null {
  if (typeof window === 'undefined') return null;
  if (!cacheMemoria.has(clave)) return null;
  return cacheMemoria.get(clave) as T;
}

export function guardarCache<T>(clave: string, datos: T): void {
  if (typeof window === 'undefined') return;
  cacheMemoria.set(clave, datos);
}

export function invalidarCache(...claves: string[]): void {
  if (typeof window === 'undefined') return;
  for (const clave of claves) {
    if (clave.endsWith('*')) {
      const prefijo = clave.slice(0, -1);
      for (const k of Array.from(cacheMemoria.keys())) {
        if (k.startsWith(prefijo)) {
          cacheMemoria.delete(k);
        }
      }
    } else {
      cacheMemoria.delete(clave);
    }
  }
}

export function iniciarCargaGlobal(): void {
  if (typeof window === 'undefined') return;
  cargasActivas += 1;
  notificarCarga();
}

export function finalizarCargaGlobal(): void {
  if (typeof window === 'undefined') return;
  cargasActivas = Math.max(0, cargasActivas - 1);
  notificarCarga();
}

export function suscribirCargaGlobal(callback: (cargando: boolean) => void): () => void {
  listenersCarga.add(callback);
  callback(cargasActivas > 0);
  return () => {
    listenersCarga.delete(callback);
  };
}
