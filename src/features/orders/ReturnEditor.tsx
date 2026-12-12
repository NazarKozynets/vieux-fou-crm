import { Button, NumberInput } from '../../shared/ui/controls';
import { FieldLabel } from '../../shared/ui/FieldLabel';
import { useContext, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { AdminApiError, adminFetch } from '../../shared/api/admin';
import { useAdminRevision } from '../../shared/api/adminRevisions';
import type { CatalogSnapshot } from '../catalog/catalog';
import type { AdminOrderDetail, ReceiveReturn } from './orderModels';
import { PendingOrderReturns } from './pendingReturns';

type Counts = { sellable: string; unsellable: string };
type Feedback = 'saved' | 'conflict' | 'unconfirmed' | 'invalid' | 'empty' | 'error';

function lineKey(item: { productId: string; size: string }) {
  return JSON.stringify([item.productId, item.size]);
}

function restoredCounts(request: ReceiveReturn | undefined) {
  const drafts: Record<string, Counts> = {};
  for (const line of request?.items ?? []) {
    const key = lineKey(line);
    const counts = drafts[key] ?? { sellable: '', unsellable: '' };
    counts[line.sellable ? 'sellable' : 'unsellable'] = String(line.quantity);
    drafts[key] = counts;
  }
  return drafts;
}

export function ReturnEditor({ order, path, locked, onSavingChange, onSaved, onRefresh }: {
  order: AdminOrderDetail;
  path: string;
  locked: boolean;
  onSavingChange: (saving: boolean) => void;
  onSaved: (order: AdminOrderDetail) => void;
  onRefresh: () => void;
}) {
  const active = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const fieldsId = useId();
  const pending = useContext(PendingOrderReturns);
  const [retry, setRetry] = useState(() => pending?.get(order.id));
  const [colors, setColors] = useState(new Map<string, string>());
  const [drafts, setDrafts] = useState<Partial<Record<string, Counts>>>(() => restoredCounts(retry));
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | undefined>(() => retry ? 'unconfirmed' : undefined);
  const liveRevision = useAdminRevision('catalog.changed');
  const eligible = order.receipt.status === 'placed' && !order.paymentTestMode &&
    ['shipped', 'delivered', 'returned'].includes(order.fulfillmentStatus);

  useEffect(() => () => active.current?.abort(), []);

  useEffect(() => {
    if (!eligible) return;
    const request = new AbortController();
    // The saved item name and variant ID remain visible if a color is absent from today's catalog.
    void adminFetch<CatalogSnapshot>('/catalog', { signal: request.signal }).then(
      ({ items }) => {
        if (!request.signal.aborted) setColors(new Map(items.map(({ id, color }) => [id, color])));
      },
      () => {},
    );
    return () => request.abort();
  }, [eligible, liveRevision]);

  if (!eligible && Object.keys(drafts).length === 0) return null;

  const returned = new Map((order.returns ?? []).map((line) => [lineKey(line), line]));
  const lines = order.receipt.items.map((line) => {
    const key = lineKey(line);
    const entry = returned.get(key);
    const received = entry?.received ?? 0;
    return { ...line, key, received, sellable: entry?.sellable ?? 0, remaining: line.quantity - received };
  });
  const hasRemaining = lines.some(({ remaining }) => remaining > 0);
  const canSubmit = eligible && !locked && !saving && (hasRemaining || !!retry);

  function change(key: string, field: keyof Counts, value: string) {
    setDrafts((previous) => ({
      ...previous, [key]: { sellable: '', unsellable: '', ...previous[key], [field]: value },
    }));
    setFeedback(undefined);
  }

  function remember(request?: ReceiveReturn) {
    if (request) pending?.set(order.id, request);
    else pending?.delete(order.id);
    setRetry(request);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || active.current) return;
    const form = event.currentTarget;

    let payload = retry;
    if (!payload) {
      const items: ReceiveReturn['items'] = [];
      for (const { key, productId, size, remaining } of lines) {
        const sellable = Number(drafts[key]?.sellable || 0);
        const unsellable = Number(drafts[key]?.unsellable || 0);
        if (!Number.isInteger(sellable) || !Number.isInteger(unsellable) ||
          sellable < 0 || unsellable < 0 || sellable + unsellable > remaining) {
          setFeedback('invalid');
          return;
        }
        if (sellable) items.push({ productId, size, quantity: sellable, sellable: true });
        if (unsellable) items.push({ productId, size, quantity: unsellable, sellable: false });
      }
      if (items.length === 0) {
        setFeedback('empty');
        return;
      }
      payload = { requestId: crypto.randomUUID(), items };
    }

    const request = new AbortController();
    active.current = request;
    remember(payload);
    setSaving(true);
    setFeedback(undefined);
    onSavingChange(true);
    const deadline = AbortSignal.timeout(15_000);

    try {
      const saved = await adminFetch<AdminOrderDetail>(path, {
        method: 'POST',
        body: JSON.stringify(payload),
        signal: AbortSignal.any([request.signal, deadline]),
      });
      if (!request.signal.aborted) {
        if (form.contains(document.activeElement)) heading.current?.focus();
        remember();
        setDrafts({});
        setFeedback('saved');
        onSaved(saved);
      }
    } catch (problem) {
      if (request.signal.aborted) return;

      if (problem instanceof AdminApiError && problem.status < 500 && ![408, 429].includes(problem.status)) {
        remember();
        setFeedback(problem.status === 409 ? 'conflict' : 'error');
      } else {
        setFeedback('unconfirmed');
      }
      onRefresh();
    } finally {
      active.current = null;
      if (!request.signal.aborted) {
        setSaving(false);
        onSavingChange(false);
      }
    }
  }

  return (
    <section className="vf-orders-detail-section">
      <h3 ref={heading} tabIndex={-1}>Приймання повернення</h3>
      <p>На склад зараховуються придатні до продажу одиниці.</p>
      <form className="vf-orders-returns" onSubmit={submit}>
        {lines.map(({ key, name, productId, size, received, sellable, remaining }, index) => (
          <fieldset key={key}>
            <legend>{name} · {size}</legend>
            <p>{[colors.get(productId), productId].filter(Boolean).join(' · ')}</p>
            <p>Прийнято {received}, з них придатних {sellable}. Ще можна прийняти {remaining}.</p>
            {(remaining > 0 || drafts[key]) && (
              <div className="vf-orders-return-inputs">
                <div>
                  <FieldLabel htmlFor={`${fieldsId}-${index}-sellable`}
                    help="Вкажіть, скільки одиниць після перевірки можна повернути в продаж.">Придатні</FieldLabel>
                  <NumberInput id={`${fieldsId}-${index}-sellable`} inputMode="numeric" min={0} max={remaining} step={1}
                    placeholder="0"
                    value={drafts[key]?.sellable ?? ''} readOnly={!!retry || !eligible}
                    onValueChange={(value) => change(key, 'sellable', value)} />
                </div>
                <div>
                  <FieldLabel htmlFor={`${fieldsId}-${index}-unsellable`}
                    help="Вкажіть кількість прийнятих одиниць, непридатних до продажу.">Непридатні</FieldLabel>
                  <NumberInput id={`${fieldsId}-${index}-unsellable`} inputMode="numeric" min={0} max={remaining} step={1}
                    placeholder="0"
                    value={drafts[key]?.unsellable ?? ''} readOnly={!!retry || !eligible}
                    onValueChange={(value) => change(key, 'unsellable', value)} />
                </div>
              </div>
            )}
          </fieldset>
        ))}
        {(hasRemaining || retry) && (
          <Button type="submit" variant="primary" icon="check" aria-disabled={!canSubmit}>
            {saving ? 'Приймаємо…' : retry ? 'Повторити приймання' : 'Підтвердити приймання'}
          </Button>
        )}
      </form>
      {!eligible && <p role="alert">Оновлений стан замовлення не дозволяє прийняти повернення.</p>}
      {feedback === 'saved' && <p role="status">Повернення прийнято.</p>}
      {feedback === 'empty' && <p role="alert">Вкажіть кількість прийнятих одиниць.</p>}
      {feedback === 'invalid' && <p role="alert">Перевірте кількість. Сума не має перевищувати доступну для повернення в кожній позиції.</p>}
      {feedback === 'conflict' && (
        <p role="alert">
          Приймання відхилено. Перевірте кількість, стан замовлення й наявність фізичного залишку для придатних одиниць.
        </p>
      )}
      {feedback === 'unconfirmed' && <p role="alert">Результат приймання не підтверджено. Повторіть той самий запит.</p>}
      {feedback === 'error' && <p role="alert">Не вдалося прийняти повернення. Спробуйте ще раз.</p>}
    </section>
  );
}
