// Thin HTTP client. The web app has no business rules: it calls the API and displays what it returns (F-26).
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

/** Nothing readable came back: no network, app stopped or restarting, error page of a proxy. */
const unreachable = () =>
  new ApiError(503, 'UNREACHABLE', 'Mémento ne répond pas. Vérifie la connexion, puis réessaie.');

export async function api<T = unknown>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method: init.method ?? 'GET',
    credentials: 'same-origin',
    headers: init.body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  }).catch(() => {
    throw unreachable();
  });
  if (res.status === 401 && !path.startsWith('/auth/login')) {
    window.dispatchEvent(new Event('memento:unauthenticated'));
  }
  const data = await res
    .text()
    .then((text) => (text ? JSON.parse(text) : null))
    .catch(() => {
      throw unreachable();
    });
  if (!res.ok)
    throw new ApiError(res.status, data?.code ?? 'ERROR', data?.message ?? res.statusText, data?.details);
  return data as T;
}

/** D-40: the fields a panel really changed; the others may have moved elsewhere since it opened. */
export function changedFields<T extends object>(now: T, before: T): Partial<T> {
  const text = (v: unknown) => JSON.stringify(v ?? null);
  return Object.fromEntries(
    Object.entries(now).filter(([k, v]) => text(v) !== text(before[k as keyof T])),
  ) as Partial<T>;
}

export const get = <T>(path: string) => api<T>(path);
export const post = <T>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body: body ?? {} });
export const patch = <T>(path: string, body: unknown) => api<T>(path, { method: 'PATCH', body });
export const put = <T>(path: string, body: unknown) => api<T>(path, { method: 'PUT', body });
export const del = <T>(path: string) => api<T>(path, { method: 'DELETE' });
