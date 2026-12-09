const TOKEN_STORAGE_KEY = 'roal_jwt_token';

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE || '/api';

export function obtenerToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function guardarToken(token: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignorar errores de almacenamiento privado
  }
}

export function limpiarToken(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignorar
  }
}

export interface ApiResultado<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
}

export async function apiFetch<T = Record<string, unknown>>(
  endpoint: string,
  options: RequestInit = {}
): Promise<ApiResultado<T>> {
  const ruta = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const url = `${API_BASE_URL}${ruta}`;

  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  const token = obtenerToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  try {
    const res = await fetch(url, {
      ...options,
      headers,
    });

    const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;

    if (!res.ok) {
      if (res.status === 401 && !ruta.includes('action=login') && !ruta.includes('action=register')) {
        limpiarToken();
      }
      return {
        ok: false,
        status: res.status,
        data: json,
        error: json?.error || `Error HTTP ${res.status}`,
      };
    }

    return {
      ok: true,
      status: res.status,
      data: json,
      error: null,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: err instanceof Error ? err.message : 'Error de red al conectar con el servidor PHP.',
    };
  }
}
