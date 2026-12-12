import { Button } from '../shared/ui/controls';
import {
  Fragment,
  type MouseEvent,
  type ReactElement,
  useEffect,
  useRef,
  useState,
} from 'react';
import { NotificationsPage } from '../features/notifications/NotificationsPage';
import type { ReceiveReturn } from '../features/orders/orderModels';
import { PendingOrderReturns } from '../features/orders/pendingReturns';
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
  const [pendingReturns] = useState(() => new Map<string, ReceiveReturn>());
  const ordersRevision = useAdminRevision('orders.changed');
  const main = useRef<HTMLElement>(null);
  const previousPath = useRef(path);
  const section = sections.find((item) => item.path === path);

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

  const page = section?.page;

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
          {sections.map(({ path: to, label, icon }) => (
            <a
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
              <span className="vf-app-nav-label">{label}</span>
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
          page === 'notifications' ? <NotificationsPage /> : (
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
