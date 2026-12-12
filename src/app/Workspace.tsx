import { Button } from '../shared/ui/controls';
import {
  Fragment,
  type MouseEvent,
  type ReactElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { NotificationsPage } from '../features/notifications/NotificationsPage';
import type { ReceiveReturn } from '../features/orders/orderModels';
import { PendingOrderReturns } from '../features/orders/pendingReturns';
import { AdminApiError, adminFetch } from '../shared/api/admin';
import { useAdminRevision } from '../shared/api/adminRevisions';

const sections = [
  {
    page: 'overview',
    path: '/overview',
    label: 'Огляд',
    icon: 'M2 11 12 2l10 9v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z M9 22v-6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v6',
  },
  {
    page: 'orders',
    path: '/orders',
    label: 'Замовлення',
    icon: 'M5 7h14a2 2 0 0 1 2 1.8l1 12a2 2 0 0 1-2 2.2H4a2 2 0 0 1-2-2.2l1-12A2 2 0 0 1 5 7Z M8 10V5a4 4 0 0 1 8 0v5',
  },
  {
    page: 'catalog',
    path: '/catalog',
    label: 'Каталог',
    icon: 'M2 7 12 1.5 22 7l-10 5.5L2 7Z M6 10l-4 2.5L12 18l10-5.5-4-2.5 M6 15.5 2 18l10 5 10-5-4-2.5',
  },
  {
    page: 'notifications',
    path: '/notifications',
    label: 'Сповіщення',
    icon: 'M12 2v1m0 0a7.5 7.5 0 0 1 7.5 7.5v2.2c0 2.3 1.1 4.1 2.5 6.3H2c1.4-2.2 2.5-4 2.5-6.3v-2.2A7.5 7.5 0 0 1 12 3Z M9.5 21a2.8 2.8 0 0 0 5 0',
  },
] as const;

export type WorkspacePages = Record<
  Exclude<(typeof sections)[number]['page'], 'notifications'>,
  ReactElement
>;

function currentPath() {
  return window.location.pathname.replace(/\/+$/, '') || '/overview';
}

export function Workspace({
  pages,
  focusOnEntry,
  loggingOut,
  logoutFailed,
  onLogout,
}: {
  pages: WorkspacePages;
  focusOnEntry: boolean;
  loggingOut: boolean;
  logoutFailed: boolean;
  onLogout: () => void;
}) {
  const [path, setPath] = useState(currentPath);
  const [unreadCount, setUnreadCount] = useState<number>();
  const [markingNotification, setMarkingNotification] = useState('');
  const [markRevision, setMarkRevision] = useState(0);
  const [pendingReturns] = useState(() => new Map<string, ReceiveReturn>());
  const ordersRevision = useAdminRevision('orders.changed');
  const notificationsRevision = useAdminRevision('notifications.changed') + markRevision;
  const notificationRead = useRef<AbortController | null>(null);
  const notificationWrite = useRef<AbortController | null>(null);
  const main = useRef<HTMLElement>(null);
  const previousPath = useRef(path);
  const section = sections.find((item) => item.path === path);
  const page = section?.page;
  const onNotificationsPage = page === 'notifications';

  const updateUnreadCount = useCallback((count: number) => {
    if (Number.isInteger(count) && count >= 0) setUnreadCount(count);
  }, []);
  const trackNotificationRead = useCallback((request: AbortController) => {
    notificationRead.current = request;
  }, []);

  useLayoutEffect(() => () => notificationWrite.current?.abort(), []);

  async function markNotificationRead(id: string) {
    if (notificationWrite.current) return;

    const request = new AbortController();
    notificationWrite.current = request;
    setMarkingNotification(id);
    try {
      await adminFetch<void>(`/notifications/${encodeURIComponent(id)}/read`, {
        method: 'PATCH',
        signal: request.signal,
      });
      if (!request.signal.aborted) {
        notificationRead.current?.abort();
        setMarkRevision((revision) => revision + 1);
      }
    } finally {
      notificationWrite.current = null;
      if (!request.signal.aborted) setMarkingNotification('');
    }
  }

  useLayoutEffect(() => {
    if (onNotificationsPage) return;

    const request = new AbortController();
    notificationRead.current = request;
    let retryTimer: number | undefined;

    async function loadCount(canRetry: boolean) {
      if (request.signal.aborted) return;
      try {
        const data = await adminFetch<{ unreadCount: number }>('/notifications?pageSize=1', {
          signal: request.signal,
        });
        if (!request.signal.aborted) updateUnreadCount(data?.unreadCount);
      } catch (error) {
        if (request.signal.aborted || !canRetry) return;
        if (error instanceof AdminApiError && error.status < 500) return;
        retryTimer = window.setTimeout(() => void loadCount(false), 1000);
      }
    }

    const timer = window.setTimeout(() => void loadCount(true), 0);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(retryTimer);
      request.abort();
    };
  }, [notificationsRevision, onNotificationsPage, updateUnreadCount]);

  useEffect(() => {
    const updatePath = () => setPath(currentPath());
    window.addEventListener('popstate', updatePath);
    return () => window.removeEventListener('popstate', updatePath);
  }, []);

  useEffect(() => {
    document.title = `${section?.label ?? 'Сторінку не знайдено'} | Vieux Fou CRM`;
    if (focusOnEntry || previousPath.current !== path) {
      main.current?.focus();
    }
    previousPath.current = path;
    return () => {
      document.title = 'Vieux Fou CRM';
    };
  }, [focusOnEntry, path, section]);

  function navigate(event: MouseEvent<HTMLAnchorElement>, to: string) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey
    ) {
      return;
    }

    event.preventDefault();
    if (
      window.location.pathname !== to ||
      window.location.search ||
      window.location.hash
    ) {
      window.history.pushState(null, '', to);
      if (to !== path) {
        setPath(to);
        return;
      }
    }
    main.current?.focus();
  }

  return (
    <div className="vf-workspace">
      <a className="vf-app-skip" href="#vf-main">
        До основного вмісту
      </a>
      <header className="vf-app-chrome">
        <a
          className="vf-app-brand"
          href="/overview"
          aria-label="Vieux Fou CRM — огляд"
          onClick={(event) => navigate(event, '/overview')}
        >
          <span className="vf-app-wordmark" aria-hidden="true" />
          <span className="vf-app-brand-caption">CRM</span>
        </a>
        <nav className="vf-app-nav" aria-label="Розділи CRM">
          {sections.map(({ page: item, path: to, label, icon }) => (
            <a
              className={item === 'notifications' ? 'vf-app-nav-notifications' : undefined}
              href={to}
              key={to}
              aria-current={path === to ? 'page' : undefined}
              onClick={(event) => navigate(event, to)}
            >
              <svg
                className="vf-app-nav-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                focusable="false"
              >
                <path d={icon} />
              </svg>
              <span className="vf-app-nav-text">
                <span className="vf-app-nav-label">{label}</span>
                {item === 'notifications' && unreadCount !== undefined && unreadCount > 0 && (
                  <>
                    {' '}
                    <span className="vf-app-nav-count">
                      <span>—</span>{' '}<span>{unreadCount > 99 ? '99+' : unreadCount}</span>
                    </span>
                  </>
                )}
              </span>
            </a>
          ))}
        </nav>
        <div className="vf-app-account">
          <Button
            className="vf-app-logout"
            type="button"
            disabled={loggingOut}
            onClick={onLogout}
          >
            {loggingOut ? 'Виходимо…' : 'Вийти'}
          </Button>
        </div>
        {logoutFailed && (
          <p className="vf-app-logout-error" role="alert">
            Не вдалося вийти. Спробуйте ще раз.
          </p>
        )}
      </header>
      <main className="vf-app-main" id="vf-main" ref={main} tabIndex={-1}>
        {page ? (
          page === 'notifications' ? (
            <NotificationsPage
              unreadCount={unreadCount}
              onUnreadCount={updateUnreadCount}
              revision={notificationsRevision}
              onReadStart={trackNotificationRead}
              marking={markingNotification}
              onMarkRead={markNotificationRead}
            />
          ) : (
            <PendingOrderReturns.Provider value={pendingReturns}>
              <Fragment key={page === 'overview' ? ordersRevision : page}>{pages[page]}</Fragment>
            </PendingOrderReturns.Provider>
          )
        ) : (
          <div className="vf-app-not-found">
            <h1>Сторінку не знайдено</h1>
            <a
              href="/overview"
              onClick={(event) => navigate(event, '/overview')}
            >
              Перейти до огляду
            </a>
          </div>
        )}
      </main>
    </div>
  );
}
