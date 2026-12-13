import { Button, Input } from '../../shared/ui/controls';
import { FieldLabel } from '../../shared/ui/FieldLabel';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { AdminApiError, adminFetch } from '../../shared/api/admin';
import { useAdminRevision } from '../../shared/api/adminRevisions';
import { Select } from '../../shared/ui/Select';
import { isImagePath, type AdminProduct, type CatalogSnapshot } from '../catalog/catalog';
import { PaymentBadge } from './PaymentBadge';
import { ReturnEditor } from './ReturnEditor';
import {
  formatMoney,
  fulfillmentLabels,
  type AdminOrderDetail,
  type AdminOrderSummary,
  type FulfillmentStatus,
  type OrderUpdate,
} from './orderModels';
import './order-detail-panel.css';

// These options mirror the admin fulfillment contract. The API validates each change.
const transitions: Record<FulfillmentStatus, readonly FulfillmentStatus[]> = {
  new: ['processing', 'cancelled'],
  processing: ['ready', 'cancelled'],
  ready: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
  returned: [],
};

const paymentMethods = {
  monobank: 'monobank',
  liqpay: 'LiqPay',
  cod: 'Оплата при отриманні',
};

const carriers = { nova_poshta: 'Нова пошта', ukrposhta: 'Укрпошта' };
const orderDate = new Intl.DateTimeFormat('uk-UA', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Kyiv',
});

interface DetailResult {
  attempt: number;
  data?: AdminOrderDetail;
  error?: { missing: boolean };
}
export type OrderSaveOutcome = 'saved' | 'unconfirmed';
type SaveStatus = OrderSaveOutcome | 'saving' | 'conflict' | 'error';
type OrderCatalog = ReadonlyMap<string, Pick<AdminProduct, 'color' | 'image'>>;
const saveTimeoutMs = 15_000;

interface OrderDetailPanelProps {
  order: AdminOrderSummary;
  onRefresh: () => void;
  onBack: () => void;
  onBusyChange: (busy: boolean) => void;
  onSaveOutcome?: (outcome: OrderSaveOutcome) => void;
}

export function OrderDetailPanel(props: OrderDetailPanelProps) {
  return <OrderDetailContent {...props} />;
}

export function OrderDetailContent({
  order,
  onRefresh,
  onBack,
  onBusyChange,
  onSaveOutcome,
  modal = false,
}: Omit<OrderDetailPanelProps, 'onBusyChange'> & {
  onBusyChange?: OrderDetailPanelProps['onBusyChange'];
  modal?: boolean;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const read = useRef<AbortController | null>(null);
  const write = useRef<AbortController | null>(null);
  const busy = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<DetailResult>();
  const [statusDraft, setStatusDraft] = useState<FulfillmentStatus | ''>('');
  const [trackingDraft, setTrackingDraft] = useState<string>();
  const [saveStatus, setSaveStatus] = useState<SaveStatus>();
  const [receiving, setReceiving] = useState(false);
  const [catalog, setCatalog] = useState<OrderCatalog>(() => new Map());
  const liveRevision = useAdminRevision('orders.changed');
  const catalogRevision = useAdminRevision('catalog.changed');
  const path = '/orders/' + encodeURIComponent(order.id);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  useEffect(() => {
    const request = new AbortController();
    read.current = request;

    void adminFetch<AdminOrderDetail>(path, { signal: request.signal }).then(
      (data) => {
        if (!request.signal.aborted) setResult({ attempt, data });
      },
      (error: unknown) => {
        if (!request.signal.aborted) {
          const missing = error instanceof AdminApiError && error.status === 404;
          setResult((prior) => ({ ...prior, attempt, error: { missing } }));
        }
      },
    );

    return () => request.abort();
  }, [attempt, liveRevision, path]);

  useEffect(() => () => {
    const request = write.current;
    write.current = null;
    request?.abort();
  }, []);

  const current = result?.attempt === attempt;
  const detail = result?.data;
  const saving = saveStatus === 'saving' || receiving;
  const hasItems = !!detail?.receipt.items.length;

  useEffect(() => {
    if (!hasItems) return;
    const request = new AbortController();
    void adminFetch<CatalogSnapshot>('/catalog', { signal: request.signal }).then(
      ({ items }) => {
        if (!request.signal.aborted) {
          setCatalog(new Map(items.map(({ id, color, image }) => [id, { color, image }])));
        }
      },
      () => {},
    );
    return () => request.abort();
  }, [catalogRevision, hasItems]);

  function changeBusy(next: boolean) {
    busy.current = next;
    onBusyChange?.(next);
  }

  function changeReceiving(next: boolean) {
    setReceiving(next);
    changeBusy(next);
  }

  function refresh() {
    read.current?.abort();
    setAttempt((previous) => previous + 1);
    onRefresh();
  }

  async function save(patch: OrderUpdate) {
    if (busy.current) return;

    const request = new AbortController();
    write.current = request;
    setSaveStatus('saving');
    changeBusy(true);

    function finishWrite() {
      if (write.current !== request) return;
      write.current = null;
      changeBusy(false);
    }

    function markUnconfirmed() {
      setSaveStatus('unconfirmed');
      onSaveOutcome?.('unconfirmed');
      if (!modal) onRefresh();
    }

    const deadline = window.setTimeout(() => {
      if (!request.signal.aborted) {
        request.abort();
        markUnconfirmed();
        finishWrite();
      }
    }, saveTimeoutMs);

    try {
      const updated = await adminFetch<AdminOrderDetail>(path, {
        method: 'PATCH',
        body: JSON.stringify(patch),
        signal: request.signal,
      });
      if (!request.signal.aborted) {
        setResult({ attempt, data: updated });
        setStatusDraft('');
        setTrackingDraft(undefined);
        setSaveStatus('saved');
        onSaveOutcome?.('saved');
        refresh();
      }
    } catch (error: unknown) {
      if (!request.signal.aborted) {
        if (error instanceof AdminApiError && error.status === 409) {
          setSaveStatus('conflict');
        } else if (error instanceof AdminApiError && error.status === 404) {
          setSaveStatus(undefined);
          read.current?.abort();
          setResult((prior) => ({ ...prior, attempt, error: { missing: true } }));
          onRefresh();
        } else if (!(error instanceof AdminApiError) || error.status >= 500) {
          markUnconfirmed();
        } else {
          setSaveStatus('error');
        }
      }
    } finally {
      window.clearTimeout(deadline);
      finishWrite();
    }
  }

  function close() {
    if (saveStatus === 'unconfirmed') onRefresh();
    onBack();
  }

  const content = (
    <>
      <header className="vf-order-panel-header">
        <Button
          className={modal ? 'vf-order-panel-close' : 'vf-order-panel-back'}
          variant="quiet"
          aria-disabled={saving}
          onClick={() => {
            if (busy.current) return;
            if (modal) dialog.current?.close();
            else close();
          }}
        >
          {modal ? 'Закрити' : 'До списку замовлень'}
        </Button>
        <OrderHeader id={titleId} order={detail ?? order} detail={detail} />
      </header>

      {!current && !detail && <p role="status">Завантажуємо замовлення…</p>}
      {current && result.error && (
        <div className="vf-orders-feedback">
          <p role="alert">
            {result.error.missing ? 'Замовлення не знайдено.' : 'Не вдалося завантажити замовлення.'}
          </p>
          <Button type="button" onClick={refresh}>
            Спробувати ще раз
          </Button>
        </div>
      )}
      {detail && (
        <>
          <OrderSnapshot order={detail} catalog={catalog} />
          <FulfillmentEditor
            order={detail}
            status={statusDraft}
            tracking={trackingDraft ?? detail.trackingNumber ?? ''}
            saveStatus={saveStatus}
            locked={!current || !!result?.error || receiving}
            onStatusChange={setStatusDraft}
            onTrackingChange={setTrackingDraft}
            onSave={(patch) => void save(patch)}
            onReload={() => { setSaveStatus(undefined); refresh(); }}
          />
          <OrderContacts customer={detail.customer} />
          <div
            className="vf-order-panel-return"
            onSubmitCapture={(event) => {
              if (!write.current) return;
              event.preventDefault();
              event.stopPropagation();
            }}
          >
            <ReturnEditor
              order={detail}
              catalog={catalog}
              path={`${path}/returns`}
              locked={!!result?.error?.missing || saveStatus === 'saving'}
              onSavingChange={changeReceiving}
              onSaved={(updated) => {
                setResult({ attempt, data: updated });
                onSaveOutcome?.('saved');
                refresh();
              }}
              onRefresh={refresh}
            />
          </div>
        </>
      )}
    </>
  );

  if (!modal) {
    return <article className="vf-order-panel" aria-labelledby={titleId}>{content}</article>;
  }

  return (
    <dialog
      className="vf-order-panel vf-orders-detail"
      aria-labelledby={titleId}
      ref={dialog}
      onClose={close}
      onCancel={(event) => {
        if (busy.current) event.preventDefault();
      }}
    >
      {content}
    </dialog>
  );
}

function OrderHeader({ id, order, detail }: {
  id: string;
  order: AdminOrderSummary;
  detail?: AdminOrderDetail;
}) {
  const city = detail?.receipt.delivery?.cityName ?? detail?.customer.city;
  const timestamp = detail?.receipt.createdAt ?? order.createdAt;
  const createdAt = new Date(timestamp);

  return (
    <>
      <h2 id={id}>{`Замовлення ${order.number}`}</h2>
      <div className="vf-order-panel-buyer">
        <span><span className="vf-order-panel-person" aria-hidden="true" />{detail?.customer.name ?? order.customerName}</span>
        {city && <span><span className="vf-order-panel-pin" aria-hidden="true" />{city}</span>}
      </div>
      <div className="vf-order-panel-meta">
        {!Number.isNaN(createdAt.getTime()) && (
          <time dateTime={timestamp}>{orderDate.format(createdAt)}</time>
        )}
        {detail?.receipt.status === 'demo' && <span>Демонстраційне замовлення</span>}
      </div>
      <dl className="vf-order-panel-summary">
        <div>
          <dt>Статус замовлення</dt>
          <dd><span className="vf-order-panel-status" data-status={order.fulfillmentStatus}>
            {fulfillmentLabels[order.fulfillmentStatus] ?? 'Невідомий статус'}
          </span></dd>
        </div>
        <div>
          <dt>Сума замовлення</dt>
          <dd><strong>{formatMoney(order.total)}</strong></dd>
        </div>
        <div>
          <dt>Оплата</dt>
          <dd><PaymentBadge {...order} /></dd>
        </div>
      </dl>
    </>
  );
}

function OrderSnapshot({ order, catalog }: { order: AdminOrderDetail; catalog: OrderCatalog }) {
  const { customer, receipt } = order;
  const { delivery } = receipt;

  return (
    <div className="vf-order-panel-snapshot">
      <section className="vf-orders-detail-section vf-order-panel-items">
        <h3>Склад замовлення</h3>
        <ul className="vf-order-panel-lines">
          {receipt.items.map((item) => {
            const image = catalog.get(item.productId)?.image;
            return (
              <li key={item.productId + '/' + item.size}>
                <ProductThumbnail key={image} image={image} />
                <div>
                  <strong>{item.name}</strong>
                  <span>Розмір {item.size} · {item.quantity} × {formatMoney(item.unitPrice)}</span>
                </div>
                <strong className="vf-order-panel-line-total">{formatMoney(item.unitPrice * item.quantity)}</strong>
              </li>
            );
          })}
        </ul>
        <dl className="vf-orders-fields">
          <dt>Товари</dt>
          <dd>{formatMoney(receipt.subtotal)}</dd>
          <dt>Доставка</dt>
          <dd>{formatMoney(receipt.shipping)}</dd>
          <dt>Усього</dt>
          <dd><strong>{formatMoney(receipt.total)}</strong></dd>
        </dl>
      </section>

      <div className="vf-order-panel-logistics">
        <section className="vf-orders-detail-section">
          <h3>Доставка</h3>
          <dl className="vf-orders-fields">
            {delivery && (
              <>
                <dt>Перевізник</dt>
                <dd><strong>{carriers[delivery.carrier]}</strong></dd>
              </>
            )}
            <dt>Місто</dt>
            <dd>{delivery?.cityName ?? customer.city}</dd>
            {delivery && (
              <>
                <dt>Відділення</dt>
                <dd>{delivery.branchName}</dd>
              </>
            )}
            <dt>Адреса</dt>
            <dd>{delivery?.address ?? customer.address}</dd>
            {delivery?.postcode && (
              <>
                <dt>Індекс</dt>
                <dd>{delivery.postcode}</dd>
              </>
            )}
          </dl>
        </section>
        <section className="vf-orders-detail-section">
          <h3>Оплата</h3>
          <dl className="vf-orders-fields">
            <dt>Поточний стан</dt>
            <dd><PaymentBadge {...order} /></dd>
            <dt>Сума</dt>
            <dd><strong>{formatMoney(order.total)}</strong></dd>
            <dt>Обраний спосіб</dt>
            <dd>{receipt.paymentMethod ? paymentMethods[receipt.paymentMethod] : 'Не збережено'}</dd>
          </dl>
        </section>
      </div>
    </div>
  );
}

function ProductThumbnail({ image }: { image?: string }) {
  const [failed, setFailed] = useState(false);

  return (
    <span className="vf-order-panel-product-thumbnail" aria-hidden="true">
      {image && isImagePath(image) && !failed ? (
        <img src={image} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : <span className="vf-order-panel-package" />}
    </span>
  );
}

function OrderContacts({ customer }: { customer: AdminOrderDetail['customer'] }) {
  return (
    <section className="vf-orders-detail-section">
      <h3>Контакти покупця</h3>
      <dl className="vf-orders-fields">
        <dt>Ім’я</dt>
        <dd>{customer.name}</dd>
        <dt>Ел. пошта</dt>
        <dd>{customer.email}</dd>
        <dt>Телефон</dt>
        <dd>{customer.phone}</dd>
      </dl>
    </section>
  );
}

function FulfillmentEditor({
  order,
  status,
  tracking,
  saveStatus,
  locked,
  onStatusChange,
  onTrackingChange,
  onSave,
  onReload,
}: {
  order: AdminOrderDetail;
  status: FulfillmentStatus | '';
  tracking: string;
  saveStatus: SaveStatus | undefined;
  locked: boolean;
  onStatusChange: (status: FulfillmentStatus | '') => void;
  onTrackingChange: (tracking: string) => void;
  onSave: (patch: OrderUpdate) => void;
  onReload: () => void;
}) {
  const trackingId = useId();
  const current = order.fulfillmentStatus;
  const canDispatch =
    order.receipt.status === 'placed' &&
    !order.paymentTestMode &&
    ((order.paymentStatus === 'paid' && order.receipt.paymentMethod !== 'cod') ||
      (order.paymentStatus === 'cod_due' && order.receipt.paymentMethod === 'cod'));
  const available = (transitions[current] ?? []).filter(
    (next) => next !== 'shipped' || canDispatch,
  );
  const next = status && available.includes(status) ? status : current;
  const requiresTracking = next === 'shipped' || next === 'delivered' || next === 'returned';
  const canEditTracking =
    ['new', 'processing', 'ready', 'shipped'].includes(current) && next !== 'cancelled';
  const trackingNumber = tracking.trim() || null;
  const patch: OrderUpdate = {};

  if (status && available.includes(status)) patch.status = status;
  if (canEditTracking && trackingNumber !== order.trackingNumber)
    patch.trackingNumber = trackingNumber;

  const saving = saveStatus === 'saving';
  const needsReload = saveStatus === 'conflict' || saveStatus === 'unconfirmed';
  const hasChanges = Object.keys(patch).length > 0;
  const canSave =
    !saving && !locked && !needsReload && hasChanges && (!requiresTracking || trackingNumber !== null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSave) onSave(patch);
  }

  return (
    <section className="vf-orders-detail-section vf-order-panel-fulfillment">
      <h3>Обробка замовлення</h3>
      <dl className="vf-orders-fields">
        <dt>ТТН</dt>
        <dd>{order.trackingNumber ?? 'Не вказано'}</dd>
      </dl>
      {(available.length > 0 || canEditTracking) && (
        <form className="vf-orders-edit" onSubmit={submit}>
          <fieldset disabled={saving || needsReload}>
            {available.length > 0 && (
              <Select className="vf-orders-status-select" label="Новий статус"
                help="Оберіть наступний етап обробки або залиште поточний статус замовлення."
                value={status && !available.includes(status) ? '' : status}
                disabled={saving || needsReload}
                onChange={onStatusChange}
                options={[
                  { value: '', label: 'Без змін' },
                  ...available.map((value) => ({ value, label: fulfillmentLabels[value] })),
                ]} />
            )}
            {canEditTracking && (
              <div className="vf-orders-tracking">
                <FieldLabel htmlFor={trackingId} help="Введіть номер накладної, який надав перевізник.">Номер ТТН</FieldLabel>
                <Input
                  id={trackingId}
                  type="text"
                  placeholder="20450000000000"
                  value={tracking}
                  onChange={(event) => onTrackingChange(event.target.value)}
                  autoComplete="off"
                  maxLength={40}
                  pattern={'[A-Za-z0-9][A-Za-z0-9\\-]{0,39}'}
                  title="До 40 латинських літер, цифр і дефісів. Почніть з літери або цифри."
                  required={requiresTracking}
                />
              </div>
            )}
            <Button type="submit" variant="primary" icon="check" aria-disabled={!canSave}>
              {saving ? 'Зберігаємо…' : 'Зберегти зміни'}
            </Button>
          </fieldset>
          {next === 'shipped' && !trackingNumber && <p>Для відправлення вкажіть номер ТТН.</p>}
          {current === 'ready' && !canDispatch && (
            <p>
              Відправлення доступне після підтвердження оплати або оформлення оплати при отриманні.
            </p>
          )}
        </form>
      )}
      {status && !available.includes(status) && status !== current && (
        <p role="alert">Оновлений стан замовлення не дозволяє вибрати «{fulfillmentLabels[status]}».</p>
      )}
      {!canEditTracking && tracking !== (order.trackingNumber ?? '') && (
        <p>Незбережений номер ТТН: {tracking || 'порожньо'}</p>
      )}
      {saveStatus === 'saved' && <p role="status">Зміни збережено.</p>}
      {saveStatus === 'error' && <p role="alert">Не вдалося зберегти зміни. Спробуйте ще раз.</p>}
      {needsReload && (
        <div className="vf-orders-feedback">
          <p role="alert">
            {saveStatus === 'conflict'
              ? 'Сервер відхилив зміну. Оновіть дані замовлення.'
              : 'Результат збереження невідомий. Оновіть дані замовлення.'}
          </p>
          <Button type="button" onClick={onReload}>
            Оновити дані
          </Button>
        </div>
      )}
    </section>
  );
}
