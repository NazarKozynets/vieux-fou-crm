import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { AdminApiError, adminFetch } from '../../shared/api/admin';
import { useAdminRevision } from '../../shared/api/adminRevisions';
import { sizes, type AdminProduct, type Size } from './catalog';

const maxPhysical = 2_147_483_647;

interface Position {
  size: Size;
  physical: number | null;
  reserved: number;
  available: number;
  version: number;
}

function mergePositions(current: Partial<Record<Size, Position>>, incoming: Position[]) {
  const latest = { ...current };
  for (const position of incoming) {
    if ((latest[position.size]?.version ?? -1) <= position.version) {
      latest[position.size] = position;
    }
  }
  return latest;
}

export function InventoryDisclosure({ product }: { product: AdminProduct }) {
  const [visited, setVisited] = useState(false);

  return (
    <details className="vf-catalog-editor-stock" onToggle={({ currentTarget }) => {
      if (currentTarget.open) setVisited(true);
    }}>
      <summary>Залишки за розмірами</summary>
      {visited && <InventoryEditor product={product} focusHeading={false} />}
    </details>
  );
}

export function InventoryEditor({ product, focusHeading = true }: {
  product: AdminProduct;
  focusHeading?: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [positions, setPositions] = useState<Partial<Record<Size, Position>>>();
  const [error, setError] = useState('');
  const liveRevision = useAdminRevision('catalog.changed');
  const path = `/inventory/${encodeURIComponent(product.id)}`;

  useEffect(() => {
    if (focusHeading) heading.current?.focus();
  }, [focusHeading]);

  useEffect(() => {
    const request = new AbortController();
    void adminFetch<{ items: Position[] }>(path, { signal: request.signal }).then(
      ({ items }) => {
        if (request.signal.aborted) return;
        setPositions((previous) => mergePositions(previous ?? {}, items));
        setError('');
      },
      () => {
        if (!request.signal.aborted) setError('Не вдалося оновити залишки.');
      },
    );
    return () => request.abort();
  }, [attempt, liveRevision, path]);

  function refresh() {
    setAttempt((value) => value + 1);
  }

  return (
    <section className="vf-catalog-inventory" aria-labelledby="vf-catalog-stock-title">
      <div className="vf-catalog-heading">
        <h2 id="vf-catalog-stock-title" ref={heading} tabIndex={-1}>Залишки · {product.color}</h2>
        <button type="button" onClick={refresh}>Оновити залишки</button>
      </div>
      <p>{product.name}</p>
      <p>Введіть повну фізичну кількість, включно з одиницями, відкладеними під замовлення.</p>
      {error && <p role="alert">{error}</p>}
      {!positions && !error && <p role="status">Завантажуємо залишки…</p>}
      {positions && (
        <table className="vf-catalog-stock" aria-label={`Залишки, ${product.color}`}>
          <thead>
            <tr><th scope="col">Розмір</th><th scope="col">Фізично</th><th scope="col">Резерв</th><th scope="col">Доступно</th></tr>
          </thead>
          <tbody>
            {sizes.map((size) => (
              <InventoryRow key={size} size={size} position={positions[size]}
                listed={product.sizes.includes(size)} path={`${path}/${size}`}
                onSaved={(saved) => setPositions((previous) => mergePositions(previous ?? {}, [saved]))}
                onRefresh={refresh} />
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function InventoryRow({ size, position, listed, path, onSaved, onRefresh }: {
  size: Size;
  position?: Position;
  listed: boolean;
  path: string;
  onSaved: (position: Position) => void;
  onRefresh: () => void;
}) {
  const feedbackId = useId();
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [draft, setDraft] = useState<{ physical: string; version: number }>();
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<'conflict' | 'error' | 'saved'>();

  useEffect(() => () => pending.current?.abort(), []);

  if (!listed && !draft) return null;

  const newer = draft && position && position.version > draft.version;
  const conflict = !!newer || feedback === 'conflict';
  const shortage = position?.physical != null && position.reserved > position.physical;
  const unavailable = !listed || !position;
  const canSave = !!draft && draft.physical !== '' && !saving && !conflict && !unavailable;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !canSave || pending.current) return;
    const request = new AbortController();
    pending.current = request;
    setSaving(true);
    setFeedback(undefined);
    try {
      const saved = await adminFetch<Position>(path, {
        method: 'PATCH',
        signal: request.signal,
        body: JSON.stringify({ physical: Number(draft.physical), expectedVersion: draft.version }),
      });
      if (!request.signal.aborted) {
        onSaved(saved);
        setDraft(undefined);
        setFeedback('saved');
      }
    } catch (problem) {
      if (!request.signal.aborted) {
        setFeedback(problem instanceof AdminApiError && problem.status === 409 ? 'conflict' : 'error');
        onRefresh();
      }
    } finally {
      pending.current = null;
      if (!request.signal.aborted) setSaving(false);
    }
  }

  return (
    <>
      <tr>
        <th scope="row">{size}</th>
        <td>
          {position?.physical == null ? (
            <span>{position ? 'Не налаштовано' : '—'}</span>
          ) : draft && (
            <span>Було {position.physical}</span>
          )}
          <form className="vf-catalog-stock-edit" onSubmit={submit}>
            <input ref={input} type="number" min={0} max={maxPhysical} step={1} inputMode="numeric"
              aria-label={`Фізична кількість, ${size}`} aria-describedby={feedbackId}
              value={draft?.physical ?? position?.physical ?? ''} readOnly={saving || unavailable}
              onChange={(event) => {
                if (!position) return;
                const physical = event.target.value;
                setDraft({ physical, version: draft?.version ?? position.version });
                if (feedback !== 'conflict') setFeedback(undefined);
              }} required />
            <button className="vf-button-primary" type="submit"
              aria-label={`Зберегти залишок, ${size}`} aria-disabled={!canSave}>
              {saving ? 'Зберігаємо…' : 'Зберегти'}
            </button>
          </form>
        </td>
        <td>{position?.reserved ?? '—'}</td>
        <td>{position?.available ?? '—'}{shortage && <span className="vf-catalog-shortage">Нестача</span>}</td>
      </tr>
      <tr className="vf-catalog-stock-feedback" hidden={listed && !conflict && !feedback}>
        <td colSpan={4} id={feedbackId}>
          {!listed ? <p role="alert">Розмір {size} прибрано з каталогу. Введена кількість залишилася у полі.</p> : (
            <>
              {feedback === 'saved' && <p role="status">Залишок {size} збережено.</p>}
              {feedback === 'error' && <p role="alert">Не вдалося зберегти залишок {size}. Спробуйте ще раз.</p>}
              {conflict && (
                <div>
                  <p role="alert">Залишок {size} змінився. Перевірте фактичну кількість і резерв.</p>
                  {newer && (
                    <button type="button" disabled={saving} onClick={() => {
                      setDraft({ physical: draft.physical, version: position.version });
                      setFeedback(undefined);
                      input.current?.focus();
                    }}>Підтвердити перегляд змін ({size})</button>
                  )}
                </div>
              )}
            </>
          )}
        </td>
      </tr>
    </>
  );
}
