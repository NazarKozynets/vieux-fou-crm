const adminPrefix = '/api/admin/';
const notifications = new EventTarget();

export class AdminApiError extends Error {
  constructor(readonly status: number) {
    super(`Помилка запиту (${status}).`);
    this.name = 'AdminApiError';
  }
}

export function onAdminUnauthorized(listener: () => void): () => void {
  notifications.addEventListener('unauthorized', listener);
  return () => notifications.removeEventListener('unauthorized', listener);
}

export async function adminFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const endpoint = new URL(`/api/admin${path}`, 'http://127.0.0.1');

  if (!path.startsWith('/') || !endpoint.pathname.startsWith(adminPrefix)) {
    throw new TypeError('Очікується шлях до адміністративного API.');
  }

  const headers = new Headers(init?.headers);

  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (typeof init?.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${endpoint.pathname}${endpoint.search}`, {
    ...init,
    headers,
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
  });

  if (!response.ok) {
    const authRequest = endpoint.pathname.startsWith(`${adminPrefix}auth/`);
    if (response.status === 401 && !authRequest && !init?.signal?.aborted) {
      notifications.dispatchEvent(new Event('unauthorized'));
    }
    throw new AdminApiError(response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}
