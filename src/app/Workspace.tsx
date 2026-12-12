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
  { page: 'overview', path: '/overview', label: 'Огляд' },
  { page: 'orders', path: '/orders', label: 'Замовлення' },
  { page: 'catalog', path: '/catalog', label: 'Каталог' },
  { page: 'notifications', path: '/notifications', label: 'Сповіщення' },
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
          aria-label="Vieux Fou — огляд"
          onClick={(event) => navigate(event, '/overview')}
        >
          <span className="vf-app-wordmark" aria-hidden="true" />
        </a>
        <nav className="vf-app-nav" aria-label="Розділи CRM">
          {sections.map(({ path: to, label }) => (
            <a
              href={to}
              key={to}
              aria-current={path === to ? 'page' : undefined}
              onClick={(event) => navigate(event, to)}
            >
              {label}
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
