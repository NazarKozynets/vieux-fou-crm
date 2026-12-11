import { useEffect, useRef, useState } from 'react';
import { AdminApiError, adminFetch } from '../../shared/api/admin';
import { categories, type AdminProduct } from './catalog';
import { ProductEditor } from './ProductEditor';
import './catalog.css';

const filters = [
  { id: 'all', label: 'Усі' },
  { id: 'active', label: 'Опубліковані' },
  { id: 'hidden', label: 'Приховані' },
] as const;

type Filter = (typeof filters)[number]['id'];
type CatalogState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; items: AdminProduct[] };

const currency = new Intl.NumberFormat('uk-UA', {
  style: 'currency',
  currency: 'UAH',
  maximumFractionDigits: 0,
});

export function CatalogPage() {
  const heading = useRef<HTMLHeadingElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [catalog, setCatalog] = useState<CatalogState>({ status: 'loading' });
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [editor, setEditor] = useState<AdminProduct | 'new' | null>(null);
  const [confirmation, setConfirmation] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void adminFetch<{ items: AdminProduct[] }>('/catalog', {
      signal: controller.signal,
    }).then(
      ({ items }) => {
        if (!controller.signal.aborted) setCatalog({ status: 'loaded', items });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        const message =
          error instanceof AdminApiError && error.status === 401
            ? 'Увійдіть, щоб переглянути каталог.'
            : 'Не вдалося завантажити каталог.';
        setCatalog({ status: 'error', message });
      },
    );
    return () => controller.abort();
  }, [attempt]);

  function openEditor(product: AdminProduct | 'new') {
    setConfirmation('');
    setEditor(product);
  }

  function closeEditor() {
    setEditor(null);
    heading.current?.focus();
  }

  function saveProduct(product: AdminProduct) {
    if (catalog.status !== 'loaded') return;
    const items =
      editor === 'new'
        ? [...catalog.items, product]
        : catalog.items.map((item) =>
            item.id === product.id ? product : item,
          );
    setCatalog({ status: 'loaded', items });
    setSearch('');
    setFilter('all');
    setConfirmation(`«${product.name}» збережено.`);
    closeEditor();
  }

  const query = search.trim().toLocaleLowerCase('uk-UA');
  const visibleItems =
    catalog.status === 'loaded'
      ? catalog.items
          .filter((product) => {
            const matchesFilter =
              filter === 'all' || product.active === (filter === 'active');
            const matchesQuery = [
              product.name,
              product.slug,
              product.color,
            ].some((value) => value.toLocaleLowerCase('uk-UA').includes(query));
            return matchesFilter && matchesQuery;
          })
          .sort((a, b) => a.name.localeCompare(b.name, 'uk-UA'))
      : [];

  return (
    <section className="vf-catalog-page" aria-labelledby="vf-catalog-title">
      <div className="vf-catalog-heading">
        <h1 id="vf-catalog-title" tabIndex={-1} ref={heading}>
          Каталог
        </h1>
        {catalog.status === 'loaded' && !editor && (
          <button
            type="button"
            className="vf-catalog-primary"
            onClick={() => openEditor('new')}
          >
            Додати товар
          </button>
        )}
      </div>

      {catalog.status === 'loading' && (
        <p role="status">Завантажуємо каталог…</p>
      )}
      {catalog.status === 'error' && (
        <div>
          <p role="alert">{catalog.message}</p>
          <button
            type="button"
            onClick={() => {
              setCatalog({ status: 'loading' });
              setAttempt((value) => value + 1);
            }}
          >
            Спробувати ще раз
          </button>
        </div>
      )}
      {confirmation && <p role="status">{confirmation}</p>}

      {editor && (
        <ProductEditor
          product={editor === 'new' ? undefined : editor}
          onCancel={closeEditor}
          onSaved={saveProduct}
        />
      )}

      {catalog.status === 'loaded' &&
        !editor &&
        (catalog.items.length === 0 ? (
          <p role="status">Товарів поки немає.</p>
        ) : (
          <>
            <div className="vf-catalog-controls">
              <input
                type="search"
                aria-label="Пошук товару"
                placeholder="Пошук товару"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <div
                className="vf-catalog-filters"
                role="group"
                aria-label="Видимість товарів"
              >
                {filters.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={filter === id}
                    onClick={() => setFilter(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {visibleItems.length ? (
              <div className="vf-catalog-results">
                <table aria-label="Товари каталогу">
                  <thead>
                    <tr>
                      <th scope="col">Товар</th>
                      <th scope="col" className="vf-catalog-category">
                        Категорія
                      </th>
                      <th scope="col">Видимість</th>
                      <th scope="col">Ціна</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleItems.map((product) => (
                      <tr key={product.id}>
                        <th scope="row">
                          <button
                            type="button"
                            className="vf-catalog-edit"
                            aria-label={`Редагувати ${product.name}`}
                            onClick={() => openEditor(product)}
                          >
                            {product.name}
                          </button>
                          <span className="vf-catalog-slug">
                            {product.slug}
                          </span>
                        </th>
                        <td className="vf-catalog-category">
                          {categories[product.category]}
                        </td>
                        <td>
                          <span
                            className={
                              product.active
                                ? 'vf-catalog-live'
                                : 'vf-catalog-hidden'
                            }
                          >
                            {product.active ? 'Опубліковано' : 'Приховано'}
                          </span>
                        </td>
                        <td>{currency.format(product.price)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p role="status">За цими умовами товарів немає.</p>
            )}
          </>
        ))}
    </section>
  );
}
