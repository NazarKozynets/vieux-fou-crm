import { Button, Choice, Icon, Input, NumberInput, Textarea } from '../../shared/ui/controls';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { AdminApiError, adminFetch } from '../../shared/api/admin';
import { Select } from '../../shared/ui/Select';
import {
  categories,
  colorPattern,
  isImagePath,
  maxGalleryImages,
  maxInitialStock,
  maxPrice,
  sizes,
  slugPattern,
  type AdminProduct,
  type CatalogModel,
  type ProductCreateInput,
  type ProductInput,
  type Size,
} from './catalog';
import { ProductPhotos } from './ProductPhotos';
import './product-editor.css';

interface Props {
  product?: AdminProduct;
  latest?: AdminProduct;
  modelId?: string;
  models: CatalogModel[];
  onCancel: () => void;
  onSaved: (product: AdminProduct) => void;
}

const categoryRequired = 'Оберіть категорію.';
const categoryOptions = (Object.keys(categories) as ProductInput['category'][])
  .map((value) => ({ value, label: categories[value] }));

const requiredTextFields = ['name', 'color', 'description', 'composition', 'fit'] as const;
const validHex = new RegExp(`^${colorPattern}$`);

function revealField(field: HTMLElement) {
  const details = field.closest('details');
  if (details) details.open = true;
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
  const failedField = useRef<HTMLElement | null>(null);
  const fieldId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [selectedModel, setSelectedModel] = useState(modelId ?? product?.modelId ?? '');
  const [category, setCategory] = useState(product?.category ?? '');
  const [price, setPrice] = useState(product ? String(product.price) : '');
  const [hex, setHex] = useState(product?.colorHex ?? '');
  const [selectedSizes, setSelectedSizes] = useState(product?.sizes ?? []);
  const [stock, setStock] = useState<Partial<Record<Size, string>>>({});
  const modelOptions = models.map(({ id, name }) => ({ value: id, label: name }));
  if (selectedModel && !modelOptions.some(({ value }) => value === selectedModel)) {
    modelOptions.unshift({ value: selectedModel, label: product?.modelName ?? 'Вибрана модель' });
  }
  if (!product?.modelId) {
    modelOptions.unshift({ value: '', label: product ? 'Поточна модель' : 'Створити окрему модель' });
  }

  useEffect(() => {
    title.current?.focus();
    return () => pending.current?.abort();
  }, []);

  useEffect(() => {
    if (saving || !failedField.current) return;
    revealField(failedField.current);
    failedField.current.focus();
    failedField.current = null;
  }, [error, saving]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const form = event.currentTarget;

    function fail(message: string, field: HTMLElement | null) {
      setError(message);
      if (field) {
        revealField(field);
        field.focus();
      }
    }

    if (!category) {
      fail(categoryRequired, document.getElementById(`${fieldId}-category`));
      return;
    }

    const data = new FormData(form);
    const text = (field: string) => String(data.get(field) ?? '').trim();
    const images = data.getAll('images').map((path) => String(path).trim()).filter(Boolean);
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

    const blank = requiredTextFields.find((field) => !input[field]);
    if (blank) {
      fail('Заповніть усі обов’язкові текстові поля.', form.querySelector(`[name="${blank}"]`));
      return;
    }
    if (!input.sizes.length) {
      fail('Оберіть принаймні один розмір.', form.querySelector('[name="sizes"]'));
      return;
    }
    function matchingGalleryField(path: string | undefined) {
      const fields = [...form.querySelectorAll<HTMLInputElement>('[name="images"]')];
      return fields.find((field) => field.value.trim() === path)
        ?? fields[0] ?? form.querySelector<HTMLElement>('.vf-product-photo-paths summary');
    }

    const invalidCover = !isImagePath(input.image);
    const invalidGalleryPath = gallery.find((path) => !isImagePath(path));
    if (invalidCover || invalidGalleryPath !== undefined) {
      fail('Вкажіть коректні шляхи до зображень у /images/.', invalidCover
        ? document.getElementById(`${fieldId}-image`) : matchingGalleryField(invalidGalleryPath));
      return;
    }
    const duplicate = gallery.find((path, index) => gallery.indexOf(path) !== index);
    if (gallery.length > maxGalleryImages || duplicate !== undefined) {
      fail('Додайте до восьми різних зображень у галерею.', matchingGalleryField(duplicate));
      return;
    }

    const request: ProductCreateInput = product ? input : {
      ...input,
      initialStock: input.sizes.map((size) => ({ size, physical: Number(text(`stock-${size}`)) })),
    };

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
          body: JSON.stringify(request),
        },
      );
      if (!controller.signal.aborted) onSaved(saved);
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error instanceof AdminApiError) {
          if (error.status === 409) failedField.current = form.querySelector('[name="slug"]');
          if (error.status === 404 && input.modelId) {
            failedField.current = document.getElementById(`${fieldId}-model`);
          }
        }
        setError(saveError(error));
      }
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  return (
    <form
      className="vf-product-editor"
      aria-labelledby="vf-catalog-editor-title"
      onSubmit={submit}
      onInvalidCapture={(event) => {
        if (event.target instanceof HTMLElement) revealField(event.target);
      }}
    >
      <header className="vf-product-heading">
        <div className="vf-product-heading-title">
          {product ? (
            <h2 id="vf-catalog-editor-title" tabIndex={-1} ref={title}>Редагування кольору</h2>
          ) : (
            <>
              <h1 id="vf-catalog-editor-title" tabIndex={-1} ref={title}>Додати товар</h1>
              <span className="vf-product-status">Чернетка</span>
            </>
          )}
        </div>
        <Button type="submit" className="vf-product-save" disabled={saving} variant="primary">
          {saving ? 'Зберігаємо…' : 'Зберегти товар'}
        </Button>
      </header>
      {error && <p role="alert" className="vf-product-feedback">{error}</p>}
      <fieldset disabled={saving} className="vf-product-fields">
        <section className="vf-product-card vf-product-model" aria-labelledby={`${fieldId}-model-title`}>
          <h2 id={`${fieldId}-model-title`}>Модель і ціна</h2>
          <div className="vf-product-field">
            <label htmlFor={`${fieldId}-name`}>Назва товару</label>
            <Input id={`${fieldId}-name`} name="name" defaultValue={product?.name} maxLength={120} required />
          </div>
          <div className="vf-product-category-price">
            <Select inputId={`${fieldId}-category`} label="Категорія" name="category" value={category}
              options={categoryOptions} placeholder="Оберіть" required
              invalid={error === categoryRequired} disabled={saving}
              onChange={(value) => {
                setCategory(value);
                if (error === categoryRequired) setError('');
              }} />
            <div className="vf-product-field">
              <label htmlFor={`${fieldId}-price`}>Ціна, ₴</label>
              {product ? (
                <NumberInput id={`${fieldId}-price`} name="price" min={0} max={maxPrice}
                  step={1} value={price} onValueChange={setPrice} required />
              ) : (
                <Input id={`${fieldId}-price`} name="price" type="number" min={0} max={maxPrice} step={1} required />
              )}
            </div>
          </div>
          <details className="vf-product-disclosure vf-product-model-details">
            <summary className="vf-summary">Деталі моделі <Icon name="chevron" /></summary>
            <div className="vf-product-detail-fields">
              <Select inputId={`${fieldId}-model`} label="Модель" value={selectedModel} options={modelOptions}
                onChange={setSelectedModel} disabled={saving} />
              <div className="vf-product-field">
                <label htmlFor={`${fieldId}-slug`}>URL-ідентифікатор</label>
                <Input id={`${fieldId}-slug`} name="slug" autoCapitalize="off" spellCheck={false}
                  defaultValue={product?.slug} maxLength={100} pattern={slugPattern}
                  title="Малі латинські літери, цифри й дефіси між словами" required />
              </div>
            </div>
          </details>
        </section>

        <section className="vf-product-card vf-product-photo-card" aria-labelledby={`${fieldId}-photo-title`}>
          <h2 id={`${fieldId}-photo-title`}>Фото</h2>
          <ProductPhotos fieldId={fieldId} image={product?.image} images={product?.images} />
        </section>

        <section className="vf-product-card vf-product-colors" aria-labelledby={`${fieldId}-color-title`}>
          <h2 id={`${fieldId}-color-title`}>Колір і розміри</h2>
          <div className="vf-product-field">
            <label htmlFor={`${fieldId}-color`}>Колір</label>
            <div className="vf-product-color-control">
              <span className="vf-product-swatch" aria-hidden="true"
                style={validHex.test(hex) ? { background: hex } : undefined} />
              <div>
                <Input id={`${fieldId}-color`} name="color" defaultValue={product?.color}
                  maxLength={80} required />
              </div>
              <div>
                <Input aria-label="HEX-код кольору" name="colorHex" placeholder="#20201F"
                  value={hex} onChange={(event) => setHex(event.target.value)}
                  autoCapitalize="off" spellCheck={false} pattern={colorPattern} maxLength={7}
                  title="Введіть HEX-код у форматі #RRGGBB" required />
              </div>
            </div>
          </div>
          <fieldset className="vf-product-size-field">
            <legend>Розміри</legend>
            <div className="vf-product-sizes">
              {sizes.map((size) => (
                <Choice key={size} name="sizes" value={size} checked={selectedSizes.includes(size)}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setSelectedSizes((current) => checked ? [...current, size] : current.filter((value) => value !== size));
                  }}>
                  {size}
                </Choice>
              ))}
            </div>
          </fieldset>
          {!product && selectedSizes.length > 0 && (
            <fieldset className="vf-product-stock">
              <legend>Доступна кількість</legend>
              <div className="vf-product-stock-fields">
                {sizes.filter((size) => selectedSizes.includes(size)).map((size) => (
                  <div className="vf-product-field" key={size}>
                    <label htmlFor={`${fieldId}-stock-${size}`}>{size}</label>
                    <Input id={`${fieldId}-stock-${size}`} name={`stock-${size}`} aria-label={`Доступно, ${size}`}
                      type="number" min={0} max={maxInitialStock} step={1} value={stock[size] ?? '0'}
                      onChange={(event) => {
                        const value = event.target.value;
                        setStock((current) => ({ ...current, [size]: value }));
                      }}
                      onBlur={(event) => {
                        if (!event.currentTarget.value && !event.currentTarget.validity.badInput) {
                          setStock((current) => ({ ...current, [size]: '0' }));
                        }
                      }} />
                  </div>
                ))}
              </div>
            </fieldset>
          )}
        </section>

        <section className="vf-product-card vf-product-description" aria-labelledby={`${fieldId}-description-title`}>
          <h2 id={`${fieldId}-description-title`}>Опис і публікація</h2>
          <div className="vf-product-field">
            <label htmlFor={`${fieldId}-description`}>Короткий опис</label>
            <Textarea id={`${fieldId}-description`} name="description" rows={2}
              defaultValue={product?.description} maxLength={1000} required />
          </div>
          <div className="vf-product-field">
            <span>Повний опис</span>
            <details className="vf-product-disclosure vf-product-full-description">
              <summary className="vf-summary">
                <span className="vf-product-open-label">Розгорнути</span>
                <span className="vf-product-close-label">Згорнути</span>
                <Icon name="chevron" />
              </summary>
              <div className="vf-product-detail-fields">
                <div className="vf-product-field">
                  <label htmlFor={`${fieldId}-composition`}>Склад</label>
                  <Textarea id={`${fieldId}-composition`} name="composition" rows={3}
                    defaultValue={product?.composition} maxLength={500} required />
                </div>
                <div className="vf-product-field">
                  <label htmlFor={`${fieldId}-fit`}>Посадка</label>
                  <Textarea id={`${fieldId}-fit`} name="fit" rows={3}
                    defaultValue={product?.fit} maxLength={500} required />
                </div>
                <div className="vf-product-field">
                  <label htmlFor={`${fieldId}-tag`}>Позначка</label>
                  <Input id={`${fieldId}-tag`} name="tag" defaultValue={product?.tag} maxLength={60} />
                </div>
              </div>
            </details>
          </div>
          <Choice kind="switch" name="active" defaultChecked={product?.active ?? false}>
            Опублікувати на вітрині
          </Choice>
        </section>
      </fieldset>

      <div className="vf-product-actions">
        <Button type="button" disabled={saving} variant="quiet" onClick={onCancel}>Скасувати</Button>
      </div>
    </form>
  );
}
