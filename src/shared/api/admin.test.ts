import { describe, expect, it, vi } from 'vitest';
import { AdminApiError, adminFetch, onAdminUnauthorized } from './admin';

describe('adminFetch', () => {
  it('requests the relative admin API without caching and preserves request options', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({ orders: [] }));
    vi.stubGlobal('fetch', fetch);
    const { signal } = new AbortController();

    await expect(adminFetch('/orders?q=VF-1', { signal })).resolves.toEqual({ orders: [] });

    expect(fetch).toHaveBeenCalledWith('/api/admin/orders?q=VF-1', {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: new Headers({ Accept: 'application/json' }),
      redirect: 'error',
      signal,
    });
  });

  it('adds JSON content type and accepts an empty response', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);

    await expect(adminFetch<void>('/orders/VF-1', { method: 'PATCH', body: '{}' })).resolves.toBeUndefined();

    expect(fetch.mock.calls[0]?.[1]?.headers).toEqual(new Headers({
      Accept: 'application/json',
      'Content-Type': 'application/json',
    }));
  });

  it('reports expired sessions for protected requests without treating a rejected password as expiry', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
    const listener = vi.fn();
    const unsubscribe = onAdminUnauthorized(listener);

    try {
      await expect(adminFetch('/auth/login')).rejects.toEqual(new AdminApiError(401));
      expect(listener).not.toHaveBeenCalled();

      await expect(adminFetch('/catalog')).rejects.toMatchObject({ status: 401 });
      expect(listener).toHaveBeenCalledOnce();
    } finally {
      unsubscribe();
    }
  });

  it('rejects paths outside the admin prefix before sending a request', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);

    await expect(adminFetch('/orders/../../orders')).rejects.toBeInstanceOf(TypeError);
    expect(fetch).not.toHaveBeenCalled();
  });
});
