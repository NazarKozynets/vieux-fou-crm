import { Button, Input } from '../../shared/ui/controls';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { adminFetch } from '../../shared/api/admin';
import { useAdminRevision } from '../../shared/api/adminRevisions';
import { Select } from '../../shared/ui/Select';
import './notifications.css';

const kinds = new Map([
  ['order.created', 'Нове замовлення'],
  ['payment.paid', 'Оплату підтверджено'],
  ['payment.review', 'Платіж на звірці'],
  ['order.cancelled', 'Замовлення скасовано'],
  ['order.returned', 'Товар повернено'],
  ['stock.sold_out', 'Товар закінчився'],
  ['stock.shortage', 'Нестача на складі'],
]);
const kindOptions = [
  { value: '', label: 'Усі типи' },
  ...Array.from(kinds, ([value, label]) => ({ value, label })),
];
const readOptions = [
  { value: '', label: 'Усі' },
  { value: 'unread', label: 'Непрочитані' },
  { value: 'read', label: 'Прочитані' },
];
const orderOptions = [
  { value: 'newest', label: 'Спочатку нові' },
  { value: 'oldest', label: 'Спочатку давні' },
];
const date = new Intl.DateTimeFormat('uk-UA', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Kyiv',
});
const maxPage = 10_000;

interface Notification {
  id: string;
  kind: string;
  title: string;
  message: string;
  createdAt: string;
  readAt: string | null;
}

interface NotificationPage {
  items: Notification[];
  total: number;
  page: number;
  pageSize: number;
  unreadCount: number;
}

interface Result {
  snapshot?: { path: string; revision: string; data: NotificationPage };
  failed?: string;
}

export function NotificationsPage() {
  const heading = useRef<HTMLHeadingElement>(null);
  const markTrigger = useRef<HTMLButtonElement | null>(null);
  const write = useRef<AbortController | null>(null);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [read, setRead] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result>({});
  const [marking, setMarking] = useState('');
  const [markError, setMarkError] = useState('');
  const liveRevision = useAdminRevision('notifications.changed');
  const q = search.trim();
  const params = new URLSearchParams({ pageSize: '20', sort });
  if (q) params.set('q', q);
  if (kind) params.set('kind', kind);
  if (read) params.set('read', read);
  const filterPath = `/notifications?${params}&page=`;
  const path = filterPath + page;
  const revision = `${path}:${attempt}:${liveRevision}`;
  const { snapshot } = result;
  const data = snapshot?.path === path ? snapshot.data : undefined;
  const failed = result.failed === revision;
  const previous = snapshot?.path.startsWith(filterPath) ? snapshot.data : undefined;
  const pages = previous ? Math.min(maxPage, Math.max(1, Math.ceil(previous.total / previous.pageSize))) : 1;
  const loading = !failed && snapshot?.revision !== revision;
  const prevDisabled = loading || page <= 1;
  const nextDisabled = loading || page >= pages;

  useEffect(() => {
    const request = new AbortController();
    const timer = window.setTimeout(() => {
      void adminFetch<NotificationPage>(path, { signal: request.signal }).then(
        (data) => {
          if (request.signal.aborted) return;
          const last = Math.max(1, Math.ceil(data.total / data.pageSize));
          if (page > last) setPage(last);
          else setResult({ snapshot: { path, revision, data } });
        },
        () => {
          if (!request.signal.aborted) setResult((prior) => ({ ...prior, failed: revision }));
        },
      );
    }, q ? 250 : 0);

    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [page, path, q, revision]);

  useEffect(() => () => write.current?.abort(), []);

  useLayoutEffect(() => {
    if (markTrigger.current && !markTrigger.current.isConnected) {
      if (document.activeElement === document.body) heading.current?.focus();
      markTrigger.current = null;
    }
  }, [path, snapshot]);

  async function markRead(id: string, button: HTMLButtonElement) {
    if (write.current) return;
    const request = new AbortController();
    write.current = request;
    markTrigger.current = document.activeElement === button ? button : null;
    setMarking(id);
    setMarkError('');
    try {
      await adminFetch<void>(`/notifications/${encodeURIComponent(id)}/read`, {
        method: 'PATCH',
        signal: request.signal,
      });
      if (!request.signal.aborted) setAttempt((value) => value + 1);
    } catch {
      if (!request.signal.aborted) setMarkError('Не вдалося позначити сповіщення прочитаним.');
    } finally {
      if (!request.signal.aborted) {
        write.current = null;
        setMarking('');
      }
    }
  }

  return (
    <section className="vf-notifications" aria-labelledby="vf-notifications-title">
      <header>
        <h1 id="vf-notifications-title" ref={heading} tabIndex={-1}>Сповіщення</h1>
        {snapshot && <p role="status">Непрочитані: {snapshot.data.unreadCount}</p>}
      </header>
      <div className="vf-notifications-controls">
        <div className="vf-select">
          <label htmlFor="vf-notifications-query">Пошук</label>
          <Input id="vf-notifications-query" type="search" value={search} maxLength={100}
            onClear={() => { setSearch(''); setPage(1); }} onChange={(event) => {
            setSearch(event.target.value);
            if (event.target.value.trim() !== q) setPage(1);
          }} />
        </div>
        <Select label="Тип події" value={kind} options={kindOptions}
          onChange={(value) => { setKind(value); setPage(1); }} />
        <Select label="Стан" value={read} options={readOptions}
          onChange={(value) => { setRead(value); setPage(1); }} />
        <Select label="Порядок" value={sort} options={orderOptions}
          onChange={(value) => { setSort(value); setPage(1); }} />
      </div>
      {!data && loading && <p role="status">Завантажуємо сповіщення…</p>}
      {failed && (
        <div>
          <p role="alert">Не вдалося завантажити сповіщення.</p>
          <Button type="button" onClick={() => setAttempt((value) => value + 1)}>Повторити</Button>
        </div>
      )}
      {markError && <p role="alert">{markError}</p>}
      {!loading && !failed && data?.items.length === 0 && (
        <p role="status">{q || kind || read ? 'Сповіщень за цими умовами немає.' : 'Сповіщень поки немає.'}</p>
      )}
      {data && data.items.length > 0 && (
        <ul className="vf-notifications-list">
          {data.items.map((item) => (
            <li key={item.id} data-unread={item.readAt === null}>
              <div>
                <p className="vf-notifications-meta">
                  <time dateTime={item.createdAt}>{date.format(new Date(item.createdAt))}</time>
                  {kinds.has(item.kind) && <span>{kinds.get(item.kind)}</span>}
                  {item.readAt === null && <strong>Непрочитано</strong>}
                </p>
                <h2>{item.title}</h2>
                <p>{item.message}</p>
              </div>
              {item.readAt === null && (
                <Button
                  type="button"
                  aria-disabled={!!marking}
                  onClick={(event) => void markRead(item.id, event.currentTarget)}
                >
                  {marking === item.id ? 'Зберігаємо…' : 'Позначити прочитаним'}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {previous && pages > 1 && (
        <nav className="vf-notifications-pagination" aria-label="Сторінки сповіщень">
          <Button type="button" aria-disabled={prevDisabled} onClick={() => {
            if (!prevDisabled) setPage(page - 1);
          }}>Попередня</Button>
          <span>Сторінка {page} з {pages}</span>
          <Button type="button" aria-disabled={nextDisabled} onClick={() => {
            if (!nextDisabled) setPage(page + 1);
          }}>Наступна</Button>
        </nav>
      )}
    </section>
  );
}
