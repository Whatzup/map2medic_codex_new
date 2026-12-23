const rawBase = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, '');
export const API_ROOT = rawBase.endsWith('/v1') ? rawBase.slice(0, -3) : rawBase;

export class ApiError extends Error {
  status: number;
  data: any;

  constructor(message: string, status: number, data?: any) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

export function isServiceUnavailableError(err: unknown): boolean {
  return err instanceof ApiError && err.status===503 &&
    (err.data?.code==='DATABASE_UNAVAILABLE' || err.data?.reason==='SCHEMA_MISSING' ||
     err.message==='Database unavailable' || err.message.startsWith('Database Connection Error'));
}

let inMemoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryAuthToken = token && token.trim() ? token.trim() : null;
}

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

export async function requestJson<T>(
  path: string,
  options?: RequestInit & { noCache?: boolean }
): Promise<T> {
  const { noCache, headers, ...rest } = options || {};
  let url = `${API_ROOT}${path}`;
  if (noCache) {
    const sep = url.includes('?') ? '&' : '?';
    url = `${url}${sep}_t=${Date.now()}`;
  }

  const isFormData = typeof FormData !== 'undefined' && rest.body instanceof FormData;
  const mergedHeaders: Record<string, string> = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    'X-Requested-With': 'XMLHttpRequest',
    ...((headers as Record<string, string>) || {}),
  };

  if (!mergedHeaders.Authorization && !mergedHeaders.authorization && inMemoryAuthToken) {
    mergedHeaders.Authorization = `Bearer ${inMemoryAuthToken}`;
  }

  const res = await fetch(url, {
    credentials: 'include',
    ...(noCache ? { cache: 'no-store' as RequestCache } : {}),
    headers: mergedHeaders,
    ...rest,
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const primary = data?.error || data?.message;
    const detail = data?.detail;
    const message =
      primary &&
      detail &&
      detail !== primary &&
      primary === 'Database Connection Error / Service Unavailable'
        ? `${primary}: ${detail}`
        : primary ||
          detail ||
          (res.status === 503
            ? 'Service temporarily unavailable'
            : `HTTP ${res.status}`);
    throw new ApiError(message, res.status, data);
  }

  return data as T;
}

export function requestAdminJson<T>(
  path: string,
  token: string,
  options?: RequestInit & { noCache?: boolean }
): Promise<T> {
  return requestJson<T>(path, {
    ...options,
    noCache: options?.noCache ?? true,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options?.headers || {}),
    },
  });
}

