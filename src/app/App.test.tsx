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

function response(status: number) {
  return new Response(null, { status });
}

function authenticated() {
  return Response.json({ authenticated: true });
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
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(authenticated()));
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
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(response(401))
      .mockResolvedValueOnce(authenticated())
      .mockResolvedValueOnce(response(204));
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
    expect(fetch).toHaveBeenNthCalledWith(
      3,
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
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockRejectedValueOnce(new TypeError('Offline'))
      .mockResolvedValueOnce(authenticated())
      .mockResolvedValueOnce(response(401));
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
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(authenticated())
        .mockResolvedValueOnce(response(503))
        .mockResolvedValueOnce(response(204)),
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
    await user.click(screen.getByRole('button', { name: 'Позначити прочитаним' }));
    await screen.findByText('Непрочитані: 0');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Сповіщення' }));

    await user.click(screen.getByRole('button', { name: 'Вийти' }));
    await screen.findByRole('heading', { name: 'Вхід до CRM' });
    expect(sockets[1]?.close).toHaveBeenCalledTimes(1);
  });

  it('restores focus if marking the last item on a page triggers a failed page change', async () => {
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
    await user.click(await screen.findByRole('link', { name: 'Сповіщення' }));
    await user.click(await screen.findByRole('button', { name: 'Наступна' }));
    await screen.findByText('Сторінка 2 з 2');
    await user.click(await screen.findByRole('button', { name: 'Позначити прочитаним' }));
    await screen.findByText('Не вдалося завантажити сповіщення.');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Сповіщення' }));
  });
});
