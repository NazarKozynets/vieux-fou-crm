import { Button, Icon, Input } from '../../shared/ui/controls';
import { FieldLabel } from '../../shared/ui/FieldLabel';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { adminFetch } from '../../shared/api/admin';
import { useAdminRevision } from '../../shared/api/adminRevisions';
import { Select } from '../../shared/ui/Select';
import { OrderDetailDialog } from './OrderDetailDialog';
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

const pageSize = 20;
const maxPage = 10_000;

interface Filters {
  status: '' | FulfillmentStatus;
  payment: PaymentFilter;
}

const shortcuts: Array<Filters & { label: string }> = [
  { label: 'Усі', status: '', payment: '' },
  { label: 'Оплачені', status: '', payment: 'paid' },
  { label: 'До відправлення', status: 'ready', payment: '' },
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

export function OrdersPage() {
  const title = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Filters>({ status: '', payment: '' });
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<ListResult>({});
  const [selected, setSelected] = useState<AdminOrderSummary>();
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

  useLayoutEffect(() => {
    if (selected || !trigger.current) return;

    // A refreshed filter can remove the row after the dialog hands focus back.
    if (!trigger.current.isConnected) {
      if (document.activeElement === document.body) title.current?.focus();
      trigger.current = null;
    } else if (!pending) {
      trigger.current = null;
    }
  }, [pending, data, selected]);

  function selectFilters(next: Filters) {
    setFilters({ status: next.status, payment: next.payment });
    setPage(1);
  }

  function refresh() {
    setAttempt((previousAttempt) => previousAttempt + 1);
  }

  function dismissDetail() {
    setSelected(undefined);
    if (trigger.current?.isConnected) {
      trigger.current.focus();
    } else {
      title.current?.focus();
    }
  }

  return (
    <section className="vf-orders-page" aria-labelledby="vf-orders-title">
      <h1 id="vf-orders-title" tabIndex={-1} ref={title}>
        Замовлення
      </h1>

      <div className="vf-orders-search">
        <FieldLabel htmlFor="vf-orders-query" help="Знайдіть замовлення за номером, даними покупця або ТТН.">
          Пошук замовлення
        </FieldLabel>
        <Input
          id="vf-orders-query"
          type="search"
          placeholder="Номер, ім’я або телефон"
          autoComplete="off"
          maxLength={100}
          value={search}
          onClear={() => { setSearch(''); setPage(1); }}
          onChange={(event) => {
            setSearch(event.target.value);
            if (event.target.value.trim() !== q) setPage(1);
          }}
        />
      </div>

      <div className="vf-orders-filters" role="group" aria-label="Фільтри замовлень">
        {shortcuts.map((choice) => (
          <Button
            key={choice.label}
            type="button"
            aria-pressed={choice.status === filters.status && choice.payment === filters.payment}
            onClick={() => selectFilters(choice)}
          >
            {choice.label}
          </Button>
        ))}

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
      </div>

      <div className="vf-orders-results">
        {pending && !data && <p role="status">Завантажуємо замовлення…</p>}
        {failed && (
          <div className="vf-orders-feedback">
            <p role="alert">Не вдалося завантажити замовлення.</p>
            <Button type="button" onClick={refresh}>
              Спробувати ще раз
            </Button>
          </div>
        )}
        {current && current.items.length === 0 && (
          <p role="status">
            {q || filters.payment || filters.status
              ? 'Замовлень не знайдено.'
              : 'Замовлень поки немає.'}
          </p>
        )}
        {/* Mobile CSS changes the display of table rows and cells. Keep the accessibility table roles explicit. */}
        {/* eslint-disable jsx-a11y/no-redundant-roles, jsx-a11y/no-interactive-element-to-noninteractive-role */}
        {data && data.items.length > 0 && (
          <table aria-label="Список замовлень" role="table">
            <thead role="rowgroup">
              <tr role="row">
                <th scope="col" role="columnheader">
                  Номер
                </th>
                <th scope="col" role="columnheader">
                  Покупець
                </th>
                <th scope="col" role="columnheader">
                  Оплата
                </th>
                <th scope="col" role="columnheader">
                  Статус
                </th>
                <th scope="col" role="columnheader">
                  Сума
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {data.items.map((order) => (
                <tr key={order.id} role="row">
                  <td className="vf-orders-number" role="cell">
                    <Button
                      type="button"
                      aria-label={'Відкрити замовлення ' + order.number}
                      aria-haspopup="dialog"
                      onClick={(event) => {
                        trigger.current = event.currentTarget;
                        setSelected(order);
                      }}
                    >
                      {order.number}
                    </Button>
                  </td>
                  <td role="cell">{order.customerName}</td>
                  <td role="cell">
                    <PaymentBadge {...order} />
                  </td>
                  <td role="cell">
                    {fulfillmentLabels[order.fulfillmentStatus] ?? 'Невідомий статус'}
                  </td>
                  <td className="vf-orders-amount" role="cell">
                    {formatMoney(order.total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {/* eslint-enable jsx-a11y/no-redundant-roles, jsx-a11y/no-interactive-element-to-noninteractive-role */}
        {previous && pages > 0 && (
          <Pagination
            page={page}
            pages={pages}
            total={previous.total}
            pending={pending}
            onChange={setPage}
          />
        )}
      </div>

      {selected && (
        <OrderDetailDialog order={selected} onDismiss={dismissDetail} onRefresh={refresh} />
      )}
    </section>
  );
}

function Pagination({
  page,
  pages,
  total,
  pending,
  onChange,
}: {
  page: number;
  pages: number;
  total: number;
  pending: boolean;
  onChange: (page: number) => void;
}) {
  const previousDisabled = pending || page <= 1;
  const nextDisabled = pending || page >= pages;

  return (
    <nav className="vf-orders-pagination" aria-label="Сторінки замовлень">
      <p role="status">
        Сторінка {page} з {pages} · Усього {total}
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
