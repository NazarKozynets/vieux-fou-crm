import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AdminApiError, adminFetch } from '../../shared/api/admin';
import {
  categories,
  colorPattern,
  imagePath,
  maxPrice,
  sizes,
  slugPattern,
  type AdminProduct,
  type CatalogModel,
  type ProductInput,
} from './catalog';

interface Props {
  product?: AdminProduct;
  latest?: AdminProduct;
  modelId?: string;
  models: CatalogModel[];
  onCancel: () => void;
  onSaved: (product: AdminProduct) => void;
}

function mergeUnchanged(draft: ProductInput, initial: AdminProduct, latest: AdminProduct) {
  const baseline = {
    ...initial,
    images: initial.images?.length ? initial.images : undefined,
    sizes: sizes.filter((size) => initial.sizes.includes(size)),
  };
  const input = { ...draft };

  function keepLatest<Field extends keyof ProductInput>(field: Field) {
    // Omitting modelId preserves the association on the server, including a concurrent change.
    if (field !== 'modelId' && JSON.stringify(draft[field]) === JSON.stringify(baseline[field])) {
      input[field] = latest[field];
    }
  }

  (Object.keys(draft) as Array<keyof ProductInput>).forEach(keepLatest);
  return input;
}

function saveError(error: unknown): string {
  if (error instanceof AdminApiError) {
    switch (error.status) {
      case 400:
        return 'Перевірте поля. Сервер відхилив дані товару.';
      case 401:
        return 'Сеанс завершився. Увійдіть знову.';
      case 403:
        return 'Сервер відхилив доступ до редагування.';
      case 404:
        return 'Модель або колір не знайдено. Перевірте вибрану модель.';
      case 409:
        return 'Товар із таким URL-ідентифікатором уже існує.';
      case 413:
        return 'Дані товару завеликі.';
      case 429:
        return 'Забагато запитів. Спробуйте трохи пізніше.';
    }
  }
  return 'Не вдалося зберегти товар. Спробуйте ще раз.';
}

export function ProductEditor({ product, latest, modelId, models, onCancel, onSaved }: Props) {
  const title = useRef<HTMLHeadingElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [selectedModel, setSelectedModel] = useState(modelId ?? product?.modelId ?? '');

  useEffect(() => {
    title.current?.focus();
    return () => pending.current?.abort();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;

    const data = new FormData(event.currentTarget);
    const text = (field: string) => String(data.get(field) ?? '').trim();
    const images = text('images')
      .split(/\r?\n/)
      .map((path) => path.trim())
      .filter(Boolean);
    const draft: ProductInput = {
      name: text('name'),
      slug: text('slug'),
      category: text('category') as ProductInput['category'],
      price: Number(text('price')),
      color: text('color'),
      colorHex: text('colorHex'),
      image: text('image'),
      images: images.length ? images : undefined,
      description: text('description'),
      composition: text('composition'),
      fit: text('fit'),
      sizes: sizes.filter((size) => data.getAll('sizes').includes(size)),
      tag: text('tag') || undefined,
      active: data.has('active'),
      modelId: selectedModel && selectedModel !== product?.modelId ? selectedModel : undefined,
    };
    const input = product && latest ? mergeUnchanged(draft, product, latest) : draft;
    const gallery = input.images ?? [];

    if (
      [
        input.name,
        input.color,
        input.description,
        input.composition,
        input.fit,
      ].some((value) => !value)
    ) {
      setError('Заповніть усі обов’язкові текстові поля.');
      return;
    }
    if (!input.sizes.length) {
      setError('Оберіть принаймні один розмір.');
      return;
    }
    if (
      [input.image, ...gallery].some(
        (path) => path.length > 240 || !imagePath.test(path),
      )
    ) {
      setError('Вкажіть коректні шляхи до зображень у /images/.');
      return;
    }
    if (gallery.length > 8 || new Set(gallery).size !== gallery.length) {
      setError('Додайте до восьми різних зображень у галерею.');
      return;
    }

    const controller = new AbortController();
    pending.current = controller;
    setSaving(true);
    setError('');
    try {
      const saved = await adminFetch<AdminProduct>(
        product ? `/catalog/${encodeURIComponent(product.id)}` : '/catalog',
        {
          method: product ? 'PATCH' : 'POST',
          signal: controller.signal,
          body: JSON.stringify(input),
        },
      );
      if (!controller.signal.aborted) onSaved(saved);
    } catch (error) {
      if (!controller.signal.aborted) setError(saveError(error));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  return (
    <form
      className="vf-catalog-editor"
      aria-labelledby="vf-catalog-editor-title"
      onSubmit={submit}
    >
      <h2 id="vf-catalog-editor-title" tabIndex={-1} ref={title}>
        {product ? 'Редагування кольору' : 'Новий колір'}
      </h2>
      <fieldset disabled={saving} className="vf-catalog-fields">
        <label className="vf-catalog-full">
          Модель
          <select name="modelId" value={selectedModel} onChange={(event) => setSelectedModel(event.target.value)}>
            {!product?.modelId && (
              <option value="">{product ? 'Поточна модель' : 'Створити окрему модель'}</option>
            )}
            {selectedModel && !models.some((model) => model.id === selectedModel) && (
              <option value={selectedModel}>{product?.modelName ?? 'Вибрана модель'}</option>
            )}
            {models.map((model) => <option value={model.id} key={model.id}>{model.name}</option>)}
          </select>
        </label>
        <label>
          Назва
          <input
            name="name"
            defaultValue={product?.name}
            maxLength={120}
            required
          />
        </label>
        <label>
          URL-ідентифікатор
          <input
            name="slug"
            autoCapitalize="off"
            spellCheck={false}
            defaultValue={product?.slug}
            maxLength={100}
            pattern={slugPattern}
            title="Малі латинські літери, цифри й дефіси між словами"
            required
          />
        </label>
        <label>
          Категорія
          <select
            name="category"
            defaultValue={product?.category ?? ''}
            required
          >
            <option value="" disabled>
              Оберіть категорію
            </option>
            {Object.entries(categories).map(([key, label]) => (
              <option value={key} key={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Ціна, ₴
          <input
            name="price"
            type="number"
            min={0}
            max={maxPrice}
            step={1}
            defaultValue={product?.price}
            required
          />
        </label>
        <label>
          Колір
          <input
            name="color"
            defaultValue={product?.color}
            maxLength={80}
            required
          />
        </label>
        <label>
          HEX-код кольору
          <input
            name="colorHex"
            placeholder="#20201f"
            defaultValue={product?.colorHex}
            pattern={colorPattern}
            maxLength={7}
            required
          />
        </label>
        <fieldset className="vf-catalog-full">
          <legend>Розміри</legend>
          <div className="vf-catalog-sizes">
            {sizes.map((size) => (
              <label key={size}>
                <input
                  type="checkbox"
                  name="sizes"
                  value={size}
                  defaultChecked={product?.sizes.includes(size)}
                />
                {size}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="vf-catalog-full">
          Шлях до обкладинки
          <input
            name="image"
            placeholder="/images/item.webp"
            autoCapitalize="off"
            spellCheck={false}
            defaultValue={product?.image}
            maxLength={240}
            required
          />
        </label>
        <label className="vf-catalog-full">
          Шляхи до фото галереї (по одному на рядок)
          <textarea
            name="images"
            rows={3}
            autoCapitalize="off"
            spellCheck={false}
            defaultValue={product?.images?.join('\n')}
            maxLength={8 * 241}
          />
        </label>
        <label className="vf-catalog-full">
          Опис
          <textarea
            name="description"
            rows={3}
            defaultValue={product?.description}
            maxLength={1000}
            required
          />
        </label>
        <label>
          Склад
          <textarea
            name="composition"
            rows={3}
            defaultValue={product?.composition}
            maxLength={500}
            required
          />
        </label>
        <label>
          Посадка
          <textarea
            name="fit"
            rows={3}
            defaultValue={product?.fit}
            maxLength={500}
            required
          />
        </label>
        <label>
          Позначка
          <input name="tag" defaultValue={product?.tag} maxLength={60} />
        </label>
        <label className="vf-catalog-publish">
          <input
            type="checkbox"
            name="active"
            defaultChecked={product?.active ?? false}
          />
          Опублікувати на вітрині
        </label>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <div className="vf-catalog-actions">
        <button type="submit" disabled={saving} className="vf-catalog-primary">
          {saving ? 'Зберігаємо…' : 'Зберегти товар'}
        </button>
        <button type="button" disabled={saving} onClick={onCancel}>
          Скасувати
        </button>
      </div>
    </form>
  );
}
