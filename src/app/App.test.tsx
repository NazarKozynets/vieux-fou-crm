// @vitest-environment jsdom

import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminFetch } from '../shared/api/admin';
import { App } from './App';

const pages = {
  overview: <h1>Огляд</h1>,
  orders: <h1>Замовлення</h1>,
  catalog: <h1>Каталог</h1>,
};
const notificationsSummary = '/api/admin/notifications?pageSize=1';
const notificationsList = '/api/admin/notifications?pageSize=20&sort=newest&page=1';

function response(status: number) {
  return new Response(null, { status });
}

function authenticated() {
  return Response.json({ authenticated: true });
}

function emptyNotifications(unreadCount: number, pageSize = 20) {
  return Response.json({ items: [], total: 0, page: 1, pageSize, unreadCount });
}

function pendingResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((fulfill) => { resolve = fulfill; });
  return { promise, resolve };
}

const sockets: TestSocket[] = [];

class TestSocket {
  onopen?: () => void;
  onclose?: () => void;
  onmessage?: (message: { data: string }) => void;
  close = vi.fn();

  constructor(readonly url: URL) {
    sockets.push(this);
  }
}

beforeEach(() => {
  sockets.length = 0;
  vi.stubGlobal('WebSocket', TestSocket);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('CRM session and navigation', () => {
  it('keeps the skip link first in the tab order after restoring a session', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input) =>
      input === notificationsSummary ? emptyNotifications(0, 1) : authenticated(),
    ));
    const user = userEvent.setup();
    render(<App pages={pages} />);

    await screen.findByRole('heading', { name: 'Огляд' });
    await user.tab();

    expect(document.activeElement).toBe(
      screen.getByRole('link', { name: 'До основного вмісту' }),
    );
  });

  it('opens the requested page after login and stays on it after signing out', async () => {
    window.history.replaceState(null, '', '/orders');
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      if (input === notificationsSummary) return emptyNotifications(0, 1);
      if (input === '/api/admin/auth/login') return authenticated();
      if (init?.method === 'DELETE') return response(204);
      return response(401);
    });
    vi.stubGlobal('fetch', fetch);
    const user = userEvent.setup();

    render(<App pages={pages} />);

    await user.type(
      await screen.findByLabelText('Пароль'),
      'synthetic-password',
    );
    await user.click(screen.getByRole('button', { name: 'Увійти' }));
    expect(
      await screen.findByRole('heading', { name: 'Замовлення' }),
    ).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('main'));
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      '/api/admin/auth/login',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ password: 'synthetic-password' }),
      }),
    );
    expect(
      screen
        .getByRole('link', { name: 'Замовлення' })
        .getAttribute('aria-current'),
    ).toBe('page');

    await user.click(screen.getByRole('link', { name: 'Каталог' }));
    expect(screen.getByRole('heading', { name: 'Каталог' })).toBeTruthy();
    expect(window.location.pathname).toBe('/catalog');
    expect(document.activeElement).toBe(screen.getByRole('main'));

    await user.click(screen.getByRole('button', { name: 'Вийти' }));
    expect(
      await screen.findByRole('heading', { name: 'Вхід до CRM' }),
    ).toBeTruthy();
    expect(window.location.pathname).toBe('/catalog');
    expect(fetch).toHaveBeenCalledWith(
      '/api/admin/auth/session',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('reports incorrect passwords and rate limiting in the form', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(response(401))
        .mockResolvedValueOnce(response(401))
        .mockResolvedValueOnce(response(429)),
    );
    const user = userEvent.setup();
    render(<App pages={pages} />);

    const password = await screen.findByLabelText('Пароль');
    await user.type(password, 'incorrect');
    await user.click(screen.getByRole('button', { name: 'Увійти' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Неправильний пароль.',
    );
    expect(password.getAttribute('aria-invalid')).toBe('true');

    await user.click(screen.getByRole('button', { name: 'Увійти' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Забагато спроб. Спробуйте пізніше.',
    );
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('retries a session check and returns to login when a protected request reports expiry', async () => {
    const checkSession = vi
      .fn<typeof globalThis.fetch>()
      .mockRejectedValueOnce(new TypeError('Offline'))
      .mockResolvedValueOnce(authenticated());
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      if (input === notificationsSummary) return emptyNotifications(0, 1);
      if (input === '/api/admin/auth/session') return checkSession(input, init);
      return response(401);
    });
    vi.stubGlobal('fetch', fetch);
    const user = userEvent.setup();
    render(<App pages={pages} />);

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Не вдалося перевірити сеанс.',
    );
    await user.click(screen.getByRole('button', { name: 'Повторити' }));
    expect(await screen.findByRole('heading', { name: 'Огляд' })).toBeTruthy();

    await act(async () => {
      await expect(adminFetch('/overview')).rejects.toMatchObject({
        status: 401,
      });
    });
    expect(screen.getByRole('status').textContent).toBe(
      'Сеанс завершився. Увійдіть ще раз.',
    );
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('retains the active session if logout fails and allows another attempt', async () => {
    const logout = vi.fn().mockResolvedValueOnce(response(503)).mockResolvedValueOnce(response(204));
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof globalThis.fetch>(async (input, init) => {
        if (input === notificationsSummary) return emptyNotifications(0, 1);
        if (init?.method === 'DELETE') return logout();
        return authenticated();
      }),
    );
    const user = userEvent.setup();
    render(<App pages={pages} />);

    await user.click(await screen.findByRole('button', { name: 'Вийти' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Не вдалося вийти. Спробуйте ще раз.',
    );
    expect(screen.getByRole('heading', { name: 'Огляд' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Вийти' }));
    expect(
      await screen.findByRole('heading', { name: 'Вхід до CRM' }),
    ).toBeTruthy();
  });

  it('aborts a session check on unmount', () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockReturnValue(new Promise(() => {}));
    vi.stubGlobal('fetch', fetch);
    const { unmount } = render(<App pages={pages} />);

    const signal = fetch.mock.calls[0]?.[1]?.signal;
    expect(signal?.aborted).toBe(false);
    unmount();
    expect(signal?.aborted).toBe(true);
  });

  it('refreshes notification history after a reconnect and closes the shared socket on logout', async () => {
    let received = false;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'DELETE') return response(204);
      if (input === '/api/admin/auth/session') return authenticated();
      if (input === notificationsSummary) return emptyNotifications(Number(received), 1);
      if (input === '/api/admin/notifications/saved/read' && init?.method === 'PATCH') {
        received = false;
        return response(204);
      }
      const items = received ? [{
        id: 'saved', kind: 'order.created', title: 'Збережена подія', message: 'Тестове замовлення',
        createdAt: '2026-01-10T12:00:00Z', readAt: null,
      }] : [];
      return Response.json({ items, total: items.length, page: 1, pageSize: 20, unreadCount: items.length });
    });
    vi.stubGlobal('fetch', fetch);
    const user = userEvent.setup();
    render(<App pages={pages} />);

    await user.click(await screen.findByRole('link', { name: 'Сповіщення' }));
    await screen.findByText('Сповіщень поки немає.');
    await waitFor(() => expect(sockets).toHaveLength(1));
    expect(sockets[0]?.url.pathname).toBe('/api/admin/realtime');
    act(() => sockets[0]?.onopen?.());
    await user.click(screen.getByRole('combobox', { name: /^Стан/ }));
    await user.click(screen.getByRole('option', { name: 'Непрочитані' }));
    await screen.findByText('Сповіщень за цими умовами немає.');
    expect(sockets).toHaveLength(1);
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('read=unread'), expect.anything(),
    );

    act(() => sockets[0]?.onclose?.());
    received = true;
    await waitFor(() => expect(sockets).toHaveLength(2), { timeout: 3000 });
    act(() => sockets[1]?.onopen?.());
    await screen.findByRole('heading', { name: 'Збережена подія' });
    expect(screen.getByRole('link', { name: 'Сповіщення — 1' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Позначити прочитаним' }));
    await screen.findByText('Непрочитані: 0');
    expect(screen.getByRole('link', { name: 'Сповіщення' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Сповіщення' }));

    await user.click(screen.getByRole('button', { name: 'Вийти' }));
    await screen.findByRole('heading', { name: 'Вхід до CRM' });
    expect(sockets[1]?.close).toHaveBeenCalledTimes(1);
  });

  it('restores focus if marking the last item on a page triggers a failed page change', async () => {
    window.history.replaceState(null, '', '/notifications');
    let marked = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/admin/auth/session') return authenticated();
      if (init?.method === 'PATCH') {
        marked = true;
        return response(204);
      }
      const page = Number(new URL(url, 'http://crm.test').searchParams.get('page'));
      if (marked && page === 1) return response(503);
      const items = marked ? [] : [{
        id: 'notice', kind: 'order.created', title: 'Подія', message: 'Тест',
        createdAt: '2026-01-10T12:00:00Z', readAt: null,
      }];
      return Response.json({ items, total: marked ? 20 : 21, page, pageSize: 20, unreadCount: items.length });
    }));
    const user = userEvent.setup();
    render(<App pages={pages} />);
    await user.click(await screen.findByRole('button', { name: 'Наступна' }));
    await screen.findByText('Сторінка 2 з 2');
    await user.click(await screen.findByRole('button', { name: 'Позначити прочитаним' }));
    await screen.findByText('Не вдалося завантажити сповіщення.');
    expect(screen.getByRole('link', { name: 'Сповіщення' })).toBeTruthy();
    expect(screen.getByText('Непрочитані: 0')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Сповіщення' }));
  });

  it('uses the notifications list for the global count on direct entry and with filters', async () => {
    window.history.replaceState(null, '', '/notifications');
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
      if (input === '/api/admin/auth/session') return authenticated();
      return emptyNotifications(input === notificationsList ? 3 : 4);
    });
    vi.stubGlobal('fetch', fetch);
    const user = userEvent.setup();
    render(<App pages={pages} />);

    const link = await screen.findByRole('link', { name: 'Сповіщення — 3' });
    expect(link.getAttribute('aria-current')).toBe('page');
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      '/api/admin/auth/session',
      notificationsList,
    ]);

    await user.click(screen.getByRole('combobox', { name: /^Стан/ }));
    await user.click(screen.getByRole('option', { name: 'Прочитані' }));
    await screen.findByText('Сповіщень за цими умовами немає.');
    expect(screen.getByRole('link', { name: 'Сповіщення — 4' })).toBeTruthy();
    expect(fetch.mock.calls.map(([url]) => url)).not.toContain(notificationsSummary);
  });

  it('recovers the global count from a transient list failure without requesting a summary', async () => {
    window.history.replaceState(null, '', '/notifications');
    const list = vi.fn()
      .mockResolvedValueOnce(response(503))
      .mockResolvedValueOnce(emptyNotifications(3));
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) =>
      input === notificationsList ? list() : authenticated(),
    );
    vi.stubGlobal('fetch', fetch);
    render(<App pages={pages} />);

    await screen.findByText('Не вдалося завантажити сповіщення.');
    await screen.findByRole('link', { name: 'Сповіщення — 3' }, { timeout: 2500 });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(list).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls.map(([url]) => url)).not.toContain(notificationsSummary);
  });

  it('refreshes the sidebar after a pending mark completes on another page without a live event', async () => {
    window.history.replaceState(null, '', '/notifications');
    const patch = pendingResponse();
    let committed = false;
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      if (input === '/api/admin/auth/session') return authenticated();
      if (input === '/api/admin/notifications/notice/read' && init?.method === 'PATCH') return patch.promise;
      if (input === notificationsSummary) return emptyNotifications(committed ? 0 : 1, 1);
      return Response.json({
        items: [{ id: 'notice', kind: 'order.created', title: 'Подія', message: 'Тест',
          createdAt: '2026-01-10T12:00:00Z', readAt: null }],
        total: 1, page: 1, pageSize: 20, unreadCount: 1,
      });
    });
    vi.stubGlobal('fetch', fetch);
    const user = userEvent.setup();
    render(<App pages={pages} />);

    await user.click(await screen.findByRole('button', { name: 'Позначити прочитаним' }));
    await user.click(screen.getByRole('link', { name: 'Огляд' }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(notificationsSummary, expect.anything()));
    expect(screen.getByRole('link', { name: 'Сповіщення — 1' })).toBeTruthy();

    await user.click(screen.getByRole('link', { name: 'Сповіщення — 1' }));
    const marking = await screen.findByRole('button', { name: 'Зберігаємо…' });
    expect(marking.getAttribute('aria-disabled')).toBe('true');
    await user.click(marking);
    await user.click(screen.getByRole('link', { name: 'Огляд' }));
    const requests = fetch.mock.calls.filter(([, init]) => init?.method === 'PATCH');
    expect(requests).toHaveLength(1);
    expect(requests[0]?.[1]?.signal?.aborted).toBe(false);

    await act(async () => {
      committed = true;
      patch.resolve(response(204));
    });
    await screen.findByRole('link', { name: 'Сповіщення' });
    expect(screen.getByRole('heading', { name: 'Огляд' })).toBeTruthy();
  });

  it('keeps the last count through a failure and refreshes it on live events on other pages', async () => {
    const summary = vi.fn()
      .mockResolvedValueOnce(emptyNotifications(3, 1))
      .mockRejectedValueOnce(new TypeError('Offline'))
      .mockResolvedValueOnce(emptyNotifications(104, 1))
      .mockResolvedValueOnce(emptyNotifications(0, 1));
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) =>
      input === notificationsSummary ? summary() : authenticated(),
    );
    vi.stubGlobal('fetch', fetch);
    render(<App pages={pages} />);

    await screen.findByRole('link', { name: 'Сповіщення — 3' });
    await waitFor(() => expect(sockets).toHaveLength(1));
    const emitChange = () => act(() => sockets[0]?.onmessage?.({
      data: JSON.stringify({ type: 'notifications.changed' }),
    }));
    emitChange();
    await waitFor(() => expect(summary).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('link', { name: 'Сповіщення — 3' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();

    emitChange();
    await screen.findByRole('link', { name: 'Сповіщення — 99+' });
    emitChange();
    await screen.findByRole('link', { name: 'Сповіщення' });
    expect(screen.getByRole('heading', { name: 'Огляд' })).toBeTruthy();
  });

  it('ignores obsolete summaries after a live event and after moving to the list', async () => {
    const staleAfterEvent = pendingResponse();
    const staleAfterNavigation = pendingResponse();
    const summary = vi.fn<(signal: AbortSignal | null | undefined) => Promise<Response>>()
      .mockReturnValueOnce(staleAfterEvent.promise)
      .mockResolvedValueOnce(emptyNotifications(3, 1))
      .mockReturnValueOnce(staleAfterNavigation.promise);
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      if (input === notificationsSummary) return summary(init?.signal);
      if (input === notificationsList) return emptyNotifications(9);
      return authenticated();
    });
    vi.stubGlobal('fetch', fetch);
    const user = userEvent.setup();
    render(<App pages={pages} />);

    await waitFor(() => expect(summary).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(sockets).toHaveLength(1));
    const emitChange = () => act(() => sockets[0]?.onmessage?.({
      data: JSON.stringify({ type: 'notifications.changed' }),
    }));
    emitChange();
    await screen.findByRole('link', { name: 'Сповіщення — 3' });
    expect(summary.mock.calls[0]?.[0]?.aborted).toBe(true);
    await act(async () => staleAfterEvent.resolve(emptyNotifications(1, 1)));
    expect(screen.getByRole('link', { name: 'Сповіщення — 3' })).toBeTruthy();

    emitChange();
    await waitFor(() => expect(summary).toHaveBeenCalledTimes(3));
    await user.click(screen.getByRole('link', { name: 'Сповіщення — 3' }));
    await screen.findByRole('link', { name: 'Сповіщення — 9' });
    expect(summary.mock.calls[2]?.[0]?.aborted).toBe(true);
    await act(async () => staleAfterNavigation.resolve(emptyNotifications(1, 1)));
    expect(screen.getByRole('link', { name: 'Сповіщення — 9' })).toBeTruthy();
  });
});
