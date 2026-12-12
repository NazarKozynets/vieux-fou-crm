import { useEffect, useRef, useState } from 'react';
import { adminFetch } from '../../shared/api/admin';
import { useAdminRevision } from '../../shared/api/adminRevisions';
import { categories, type AdminProduct, type CatalogModel, type CatalogSnapshot } from './catalog';
import { InventoryDisclosure, InventoryEditor } from './InventoryEditor';
import { ModelEditor } from './ModelEditor';
import { ProductEditor } from './ProductEditor';
import './catalog.css';

const filters = [
  { id: 'all', label: 'Усі' },
  { id: 'active', label: 'Опубліковані' },
  { id: 'hidden', label: 'Приховані' },
] as const;

type Filter = (typeof filters)[number]['id'];
interface Group {
  id: string;
  name: string;
  model?: CatalogModel;
  products: AdminProduct[];
}

type Editor = { kind: 'product'; product?: AdminProduct; modelId?: string } |
  { kind: 'inventory'; product: AdminProduct };

const currency = new Intl.NumberFormat('uk-UA', {
  style: 'currency', currency: 'UAH', maximumFractionDigits: 0,
});

function productGroup(product: AdminProduct): Group {
  const name = product.modelName ?? product.name;
  return {
    id: product.modelId ?? product.id,
    name,
    model: product.modelId ? { id: product.modelId, name, measurements: product.measurements ?? [] } : undefined,
    products: [],
  };
}

function groupsFrom(snapshot: CatalogSnapshot | undefined) {
  const grouped = new Map<string, Group>();
  for (const model of snapshot?.models ?? []) {
    grouped.set(model.id, { id: model.id, name: model.name, model, products: [] });
  }
  for (const product of snapshot?.items ?? []) {
    const id = product.modelId ?? product.id;
    const group = grouped.get(id) ?? productGroup(product);
    group.products.push(product);
    grouped.set(id, group);
  }
  return [...grouped.values()].sort((a, b) => a.name.localeCompare(b.name, 'uk-UA'));
}

export function CatalogPage() {
  const heading = useRef<HTMLHeadingElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [snapshot, setSnapshot] = useState<CatalogSnapshot>();
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Group>();
  const [editor, setEditor] = useState<Editor>();
  const [confirmation, setConfirmation] = useState('');
  const liveRevision = useAdminRevision('catalog.changed');

  useEffect(() => {
    const request = new AbortController();
    pending.current = request;
    void adminFetch<CatalogSnapshot>('/catalog', { signal: request.signal }).then(
      (data) => {
        if (request.signal.aborted) return;
        setSnapshot(data);
        setError(false);
      },
      () => {
        if (!request.signal.aborted) setError(true);
      },
    );
    return () => request.abort();
  }, [attempt, liveRevision]);

  function refresh() {
    pending.current?.abort();
    setAttempt((value) => value + 1);
  }

  function saveProduct(product: AdminProduct) {
    setSnapshot((previous) => ({
      ...previous,
      items: previous?.items.some((item) => item.id === product.id)
        ? previous.items.map((item) => item.id === product.id ? product : item)
        : [...(previous?.items ?? []), product],
    }));
    setSelected(productGroup(product));
    setEditor(undefined);
    setConfirmation(`Колір «${product.color}» збережено.`);
    refresh();
  }

  function saveModel(model: CatalogModel) {
    setSnapshot((previous) => ({
      items: previous?.items ?? [],
      models: [...(previous?.models ?? []).filter((item) => item.id !== model.id), model],
    }));
    setConfirmation(`Модель «${model.name}» збережено.`);
    refresh();
  }

  const groups = groupsFrom(snapshot);
  const active = selected && (groups.find(({ id }) => id === selected.id) ?? selected);
  const editingProduct = editor?.kind === 'product' ? editor.product : undefined;
  const latestProduct = editingProduct && snapshot?.items.find(({ id }) => id === editingProduct.id);
  const models = groups.flatMap(({ model }) => model ? [model] : []);
  const query = search.trim().toLocaleLowerCase('uk-UA');
  const matchesQuery = (value: string) => value.toLocaleLowerCase('uk-UA').includes(query);
  const visible = groups.flatMap((group) => {
    const products = group.products.filter((product) => (
      (filter === 'all' || product.active === (filter === 'active')) &&
      (matchesQuery(group.name) || [product.name, product.color, product.slug].some(matchesQuery))
    ));
    return products.length || (group.products.length === 0 && filter === 'all' && matchesQuery(group.name))
      ? [{ ...group, products }]
      : [];
  });

  return (
    <section className="vf-catalog-page" aria-labelledby="vf-catalog-title">
      <div className="vf-catalog-heading">
        <h1 id="vf-catalog-title" tabIndex={-1} ref={heading}>Каталог</h1>
        {snapshot && !active && !editor && (
          <button type="button" className="vf-button-primary" onClick={() => {
            setConfirmation('');
            setEditor({ kind: 'product' });
          }}>Додати товар</button>
        )}
      </div>

      {!snapshot && !error && <p role="status">Завантажуємо каталог…</p>}
      {error && (
        <div>
          <p role="alert">Не вдалося оновити каталог.</p>
          <button type="button" onClick={refresh}>Спробувати ще раз</button>
        </div>
      )}
      {confirmation && <p role="status">{confirmation}</p>}

      {active && editor?.kind !== 'product' && (
        <button type="button" className="vf-catalog-back" onClick={() => {
          setConfirmation('');
          if (editor) setEditor(undefined);
          else {
            setSelected(undefined);
            heading.current?.focus();
          }
        }}>{editor ? 'До моделі' : 'До каталогу'}</button>
      )}
      {editor?.kind === 'product' && (
        <>
          {editingProduct && <InventoryDisclosure product={latestProduct ?? editingProduct} />}
          <ProductEditor product={editingProduct} modelId={editor.modelId} models={models}
            latest={latestProduct} onCancel={() => {
              setEditor(undefined);
              if (!active) heading.current?.focus();
            }} onSaved={saveProduct} />
        </>
      )}
      {editor?.kind === 'inventory' && (
        <InventoryEditor product={snapshot?.items.find(({ id }) => id === editor.product.id) ?? editor.product} />
      )}
      {active && !editor && (
        <CatalogModelView group={active} onSaved={saveModel} onOpen={(next) => {
          setConfirmation('');
          setEditor(next);
        }} />
      )}

      {snapshot && !active && !editor && (
        <>
          <div className="vf-catalog-controls">
            <input type="search" aria-label="Пошук моделі або кольору" placeholder="Пошук моделі або кольору"
              value={search} onChange={(event) => setSearch(event.target.value)} />
            <div className="vf-catalog-filters" role="group" aria-label="Видимість кольорів">
              {filters.map(({ id, label }) => (
                <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>
              ))}
            </div>
          </div>
          {visible.length === 0 ? (
            <p role="status">{query || filter !== 'all' ? 'За цими умовами моделей немає.' : 'Моделей поки немає.'}</p>
          ) : (
            <ul className="vf-catalog-groups" aria-label="Моделі каталогу">
              {visible.map((group) => (
                <li key={group.id}>
                  <button type="button" className="vf-catalog-edit" onClick={() => {
                    setConfirmation('');
                    setSelected(groups.find(({ id }) => id === group.id));
                  }}>{group.name}</button>
                  {group.products.length ? (
                    <ul className="vf-catalog-colors">
                      {group.products.map((product) => <li key={product.id}><ColorName product={product} /></li>)}
                    </ul>
                  ) : <span>Кольорів поки немає</span>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function ColorName({ product }: { product: AdminProduct }) {
  return (
    <span className="vf-catalog-color">
      <span className="vf-catalog-swatch" style={{ backgroundColor: product.colorHex }} aria-hidden="true" />
      {product.color}
      <span className={product.active ? 'vf-catalog-live' : 'vf-catalog-hidden'}>
        {product.active ? 'Опубліковано' : 'Приховано'}
      </span>
    </span>
  );
}

function CatalogModelView({ group, onSaved, onOpen }: {
  group: Group;
  onSaved: (model: CatalogModel) => void;
  onOpen: (editor: Editor) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  return (
    <section aria-labelledby="vf-catalog-model-title">
      <h2 id="vf-catalog-model-title" ref={heading} tabIndex={-1}>{group.name}</h2>
      {group.model && <ModelEditor model={group.model} onSaved={onSaved} />}
      <div className="vf-catalog-heading vf-catalog-variants-heading">
        <h3>Кольори</h3>
        {group.model && (
          <button type="button" onClick={() => onOpen({ kind: 'product', modelId: group.model?.id })}>
            Додати колір
          </button>
        )}
      </div>
      {group.products.length === 0 && <p>У моделі поки немає кольорів.</p>}
      <ul className="vf-catalog-variants">
        {group.products.map((product) => (
          <li key={product.id}>
            <div>
              <ColorName product={product} />
              <span className="vf-catalog-slug">{product.slug}</span>
              <p>{categories[product.category]} · {currency.format(product.price)} · {product.sizes.join(', ')}</p>
            </div>
            <div className="vf-catalog-variant-actions">
              <button type="button" aria-label={`Редагувати колір ${product.color}`}
                onClick={() => onOpen({ kind: 'product', product })}>Редагувати</button>
              <button type="button" aria-label={`Залишки, ${product.color}`}
                onClick={() => onOpen({ kind: 'inventory', product })}>Залишки</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
