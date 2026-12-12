import { Button, Icon, Input } from '../../shared/ui/controls';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { adminFetch } from '../../shared/api/admin';
import { useAdminRevision } from '../../shared/api/adminRevisions';
import { Select } from '../../shared/ui/Select';
import { OrderDetailPanel, type OrderSaveOutcome } from './OrderDetailPanel';
import { PaymentBadge } from './PaymentBadge';
import {
  fulfillmentLabels,
  formatMoney,
  type AdminOrderPage,
  type AdminOrderSummary,
  type FulfillmentStatus,
  type PaymentFilter,
} from './orderModels';
import './orders.css';
import './orders-workspace.css';

const pageSize = 20;
const maxPage = 10_000;
const narrowViewport = '(max-width: 1024px)';
const orderDate = new Intl.DateTimeFormat('uk-UA', { dateStyle: 'medium', timeZone: 'Europe/Kyiv' });

interface Filters {
  status: '' | FulfillmentStatus;
  payment: PaymentFilter;
}

const shortcuts: Array<Filters & { label: string }> = [
  { label: 'Усі замовлення', status: '', payment: '' },
  { label: fulfillmentLabels.new, status: 'new', payment: '' },
  { label: fulfillmentLabels.processing, status: 'processing', payment: '' },
  { label: fulfillmentLabels.ready, status: 'ready', payment: '' },
];
const statuses = [
  { value: '' as const, label: 'Усі статуси' },
  ...(Object.keys(fulfillmentLabels) as FulfillmentStatus[])
    .map((value) => ({ value, label: fulfillmentLabels[value] })),
];
const payments = [
  { value: '', label: 'Усі платежі' },
  { value: 'paid', label: 'Оплачено' },
  { value: 'unpaid', label: 'Не оплачено' },
] as const;

interface PageRequest {
  path: string;
  attempt: number;
  liveRevision: number;
}

interface ListResult {
  success?: PageRequest & { data: AdminOrderPage };
  error?: PageRequest;
}

interface Selection {
  order?: AdminOrderSummary;
  opened: boolean;
}

interface SaveNotice {
  id: string;
  number: string;
  outcome: OrderSaveOutcome;
}

function subscribeToViewport(onChange: () => void) {
  const viewport = window.matchMedia?.(narrowViewport);
  viewport?.addEventListener('change', onChange);
  return () => viewport?.removeEventListener('change', onChange);
}

function isNarrowViewport() {
  return window.matchMedia?.(narrowViewport)?.matches ?? false;
}

export function OrdersPage() {
  const title = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const returningFocus = useRef<HTMLButtonElement>(null);
  const detail = useRef<HTMLElement>(null);
  const focusedDetailControl = useRef<HTMLElement>(null);
  const keyboardFocusOrder = useRef<string>(null);
  const wasShowingNarrowDetail = useRef(false);
  const writing = useRef(false);
  const narrow = useSyncExternalStore(subscribeToViewport, isNarrowViewport);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Filters>({ status: '', payment: '' });
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<ListResult>({});
  const [selection, setSelection] = useState<Selection>({ opened: false });
  const [busy, setBusy] = useState(false);
  const [saveNotice, setSaveNotice] = useState<SaveNotice>();
  const liveRevision = useAdminRevision('orders.changed');

  const q = search.trim();
  const params = new URLSearchParams({ pageSize: String(pageSize) });
  if (q) params.set('q', q);
  if (filters.status) params.set('status', filters.status);
  if (filters.payment) params.set('payment', filters.payment);
  const filterPath = '/orders?' + params.toString() + '&page=';
  const path = filterPath + page;

  useEffect(() => {
    const request = new AbortController();
    const timer = window.setTimeout(
      () => {
        void adminFetch<AdminOrderPage>(path, { signal: request.signal }).then(
          (data) => {
            if (request.signal.aborted) return;

            const lastPage = Math.max(1, Math.ceil(data.total / data.pageSize));
            if (page > lastPage) {
              setPage(lastPage);
              return;
            }

            setResult({ success: { path, attempt, liveRevision, data } });
          },
          () => {
            if (!request.signal.aborted) {
              setResult((previous) => ({ ...previous, error: { path, attempt, liveRevision } }));
            }
          },
        );
      },
      q ? 250 : 0,
    );

    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [q, path, page, attempt, liveRevision]);

  const { success, error } = result;
  const failed = error?.path === path && error.attempt === attempt && error.liveRevision === liveRevision;
  const current =
    success?.path === path && success.attempt === attempt && success.liveRevision === liveRevision
      ? success.data : undefined;
  const pending = !current && !failed;
  const previous = success?.path.startsWith(filterPath) ? success.data : undefined;
  const data = success?.path === path ? success.data : undefined;
  const pages = previous ? Math.min(maxPage, Math.ceil(previous.total / previous.pageSize)) : 0;

  // Only a successful current response can displace the selection, and only after any write finishes.
  if (current && !busy) {
    const retained = current.items.find((item) => item.id === selection.order?.id);
    const nextOrder = retained ?? current.items[0];
    if (nextOrder !== selection.order) {
      setSelection({ order: nextOrder, opened: !!retained && selection.opened });
    }
  }

  const order = selection.order;
  const showNarrowDetail = narrow && !!order && (selection.opened || busy);
  const showDetail = !!order && (!narrow || showNarrowDetail);
  const displacedNotice = showDetail && saveNotice?.id === order.id ? undefined : saveNotice;

  useLayoutEffect(() => {
    if (detail.current) detail.current.scrollTop = 0;
  }, [order?.id]);

  useLayoutEffect(() => {
    const wasShowing = wasShowingNarrowDetail.current;
    wasShowingNarrowDetail.current = showNarrowDetail;
    const focusFromCard = keyboardFocusOrder.current !== null &&
      keyboardFocusOrder.current === selection.order?.id;
    keyboardFocusOrder.current = null;

    if ((focusFromCard || (showNarrowDetail && !wasShowing)) && !detail.current?.contains(document.activeElement)) {
      detail.current?.focus({ preventScroll: !narrow });
    } else if (narrow && wasShowing && !showNarrowDetail) {
      if (trigger.current?.isConnected) {
        trigger.current.focus();
        returningFocus.current = trigger.current;
      } else {
        title.current?.focus();
      }
    }

    if (focusedDetailControl.current && !focusedDetailControl.current.isConnected) {
      focusedDetailControl.current = null;
      if (!narrow && document.activeElement === document.body) {
        if (detail.current) detail.current.focus({ preventScroll: true });
        else title.current?.focus();
      }
    }

    // A refresh that was pending on return can still remove the freshly focused card.
    if (narrow && !showNarrowDetail && returningFocus.current && !returningFocus.current.isConnected) {
      if (document.activeElement === document.body) title.current?.focus();
      returningFocus.current = null;
    } else if (!pending || !narrow || showNarrowDetail) {
      returningFocus.current = null;
    }
  }, [narrow, showNarrowDetail, pending, data, selection]);

  function selectFilters(next: Filters) {
    setSaveNotice(undefined);
    setFilters({ status: next.status, payment: next.payment });
    setPage(1);
  }

  const refresh = useCallback(() => {
    setAttempt((previousAttempt) => previousAttempt + 1);
  }, []);

  const back = useCallback(() => {
    if (writing.current) return;
    setSelection((previousSelection) => ({ ...previousSelection, opened: false }));
  }, []);

  const changeBusy = useCallback((next: boolean) => {
    writing.current = next;
    if (next) setSaveNotice(undefined);
    setBusy(next);
  }, []);

  return (
    <section className="vf-orders-page vf-orders-workspace" aria-labelledby="vf-orders-title">
      <header className="vf-orders-workspace-header" hidden={showNarrowDetail}>
        <h1 id="vf-orders-title" tabIndex={-1} ref={title}>Замовлення</h1>
        <div className="vf-orders-shortcuts" role="group" aria-label="Швидкі фільтри">
          {shortcuts.map((choice) => (
            <Button
              key={choice.label}
              variant="quiet"
              aria-pressed={choice.status === filters.status && choice.payment === filters.payment}
              onClick={() => selectFilters(choice)}
            >
              {choice.label}
            </Button>
          ))}
        </div>
      </header>

      {displacedNotice && (
        <p className="vf-orders-save-notice" role={displacedNotice.outcome === 'saved' ? 'status' : 'alert'}>
          {displacedNotice.outcome === 'saved'
            ? `Зміни збережено в замовленні ${displacedNotice.number}.`
            : `Результат збереження замовлення ${displacedNotice.number} не підтверджено.`}
        </p>
      )}

      <div className="vf-orders-split">
        <div className="vf-orders-queue" hidden={showNarrowDetail}>
          <div className="vf-orders-queue-toolbar">
            <Input
              type="search"
              aria-label="Пошук замовлення"
              placeholder="Номер, покупець або ТТН"
              autoComplete="off"
              maxLength={100}
              value={search}
              onClear={() => { setSearch(''); setPage(1); setSaveNotice(undefined); }}
              onChange={(event) => {
                setSearch(event.target.value);
                if (event.target.value.trim() !== q) {
                  setPage(1);
                  setSaveNotice(undefined);
                }
              }}
            />
            <div className="vf-orders-queue-options">
              <details className="vf-orders-more-filters">
                <summary className="vf-button vf-summary">Фільтри <Icon name="chevron" /></summary>
                <div>
                  <Select label="Статус" help="Оберіть етап обробки, за яким потрібно відфільтрувати замовлення."
                    value={filters.status} options={statuses}
                    onChange={(status) => selectFilters({ ...filters, status })} />
                  <Select label="Оплата" help="Оберіть потрібний стан оплати."
                    value={filters.payment} options={payments}
                    onChange={(payment) => selectFilters({ ...filters, payment })} />
                </div>
              </details>
              {previous && <p role="status" className="vf-orders-result-total">Знайдено: {previous.total}</p>}
            </div>
          </div>

          {pending && !data?.items.length && <p role="status">Завантажуємо замовлення…</p>}
          {failed && (
            <div className="vf-orders-feedback">
              <p role="alert">Не вдалося завантажити замовлення.</p>
              <Button onClick={refresh}>Спробувати ще раз</Button>
            </div>
          )}
          {current && current.items.length === 0 && (
            <p role="status">
              {q || filters.payment || filters.status
                ? 'Замовлень не знайдено.'
                : 'Замовлень поки немає.'}
            </p>
          )}
          {!!data?.items.length && (
            <ul className="vf-orders-card-list" aria-label="Список замовлень" aria-busy={pending}>
              {data.items.map((item) => {
                const createdAt = new Date(item.createdAt);
                return (
                  <li key={item.id}>
                    <Button
                      className="vf-orders-card"
                      aria-current={showDetail && order.id === item.id ? true : undefined}
                      aria-disabled={busy || undefined}
                      onClick={(event) => {
                        if (writing.current) return;
                        setSaveNotice(undefined);
                        trigger.current = event.currentTarget;
                        if (!narrow && event.detail === 0) keyboardFocusOrder.current = item.id;
                        setSelection({ order: item, opened: true });
                      }}
                    >
                      <span className="vf-orders-card-row">
                        <strong className="vf-orders-card-number">{item.number}</strong>
                        <span className="vf-orders-card-status" data-status={item.fulfillmentStatus}>
                          {fulfillmentLabels[item.fulfillmentStatus] ?? 'Невідомий статус'}
                        </span>
                      </span>
                      <span className="vf-orders-card-meta">
                        <span className="vf-orders-card-row">
                          <span>{item.customerName}</span>
                          {!Number.isNaN(createdAt.getTime()) && (
                            <time dateTime={item.createdAt}>{orderDate.format(createdAt)}</time>
                          )}
                        </span>
                        {item.trackingNumber && <span>ТТН {item.trackingNumber}</span>}
                      </span>
                      <span className="vf-orders-card-row">
                        <strong className="vf-orders-card-total">{formatMoney(item.total)}</strong>
                        <PaymentBadge {...item} />
                      </span>
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
          {pages > 0 && (
            <Pagination page={page} pages={pages} pending={pending} onChange={(nextPage) => {
              setPage(nextPage);
              setSaveNotice(undefined);
            }} />
          )}
        </div>

        {showDetail && (
          <section
            className="vf-orders-workspace-detail"
            aria-label={'Замовлення ' + order.number}
            tabIndex={-1}
            ref={detail}
            onFocusCapture={(event) => {
              focusedDetailControl.current = event.target;
              if (!selection.opened) setSelection({ order, opened: true });
            }}
            onBlurCapture={(event) => {
              if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
                focusedDetailControl.current = null;
              }
            }}
          >
            <OrderDetailPanel
              key={order.id}
              order={order}
              onRefresh={refresh}
              onBack={back}
              onBusyChange={changeBusy}
              onSaveOutcome={(outcome) => setSaveNotice({ id: order.id, number: order.number, outcome })}
            />
          </section>
        )}
      </div>
    </section>
  );
}

function Pagination({
  page,
  pages,
  pending,
  onChange,
}: {
  page: number;
  pages: number;
  pending: boolean;
  onChange: (page: number) => void;
}) {
  const previousDisabled = pending || page <= 1;
  const nextDisabled = pending || page >= pages;

  return (
    <nav className="vf-orders-pagination" aria-label="Сторінки замовлень">
      <p role="status">
        Сторінка {page} з {pages}
      </p>
      {pages > 1 && (
        <div>
          <Button
            type="button"
            aria-disabled={previousDisabled}
            onClick={() => {
              if (!previousDisabled) onChange(page - 1);
            }}
          >
            Попередня
          </Button>
          <Button
            type="button"
            aria-disabled={nextDisabled}
            onClick={() => {
              if (!nextDisabled) onChange(page + 1);
            }}
          >
            Наступна
          </Button>
        </div>
      )}
    </nav>
  );
}
