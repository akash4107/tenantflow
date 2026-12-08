let token: string | null = null;
let inflight: Promise<string | null> | null = null;

export class ApiError extends Error { constructor(public status: number, message: string, public retryAfter?: number) { super(message); } }
export const getToken = () => token;
export const setToken = (t: string | null) => { token = t; };

/** Single-flight refresh: concurrent callers share one request, so rotation never trips reuse detection. */
export function refresh(): Promise<string | null> {
  if (!inflight) {
    inflight = fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'include' })
      .then(async (r) => (token = r.ok ? (await r.json()).accessToken : null))
      .catch(() => (token = null))
      .finally(() => { inflight = null; });
  }
  return inflight;
}

export async function api<T = any>(path: string, init: { method?: string; body?: unknown } = {}, retried = false): Promise<T> {
  const res = await fetch(path, {
    method: init.method ?? 'GET', credentials: 'include',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  if (res.status === 401 && !retried && !path.startsWith('/api/v1/auth/')) {
    if (await refresh()) return api<T>(path, init, true);
  }
  if (!res.ok) {
    const b = await res.json().catch(() => ({}));
    const msg = res.status === 429 ? 'Too many requests. Wait a moment, then try again.' : Array.isArray(b.message) ? b.message.join(', ') : b.message || `Request failed (${res.status})`;
    throw new ApiError(res.status, msg, Number(res.headers.get('retry-after')) || undefined);
  }
  return res.status === 204 ? (null as T) : res.json();
}
