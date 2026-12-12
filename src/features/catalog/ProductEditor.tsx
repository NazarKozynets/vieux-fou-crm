import { useEffect, useId, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { AdminApiError, adminFetch } from '../../shared/api/admin';
import { Button, Choice, Icon, Input, NumberInput, Textarea } from '../../shared/ui/controls';
import { FieldHelp, FieldLabel } from '../../shared/ui/FieldLabel';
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
} from './catalog';
import { initialProductFields, writeProductDraft, type DraftStorageResult, type ProductFields } from './productDraft';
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
const photoRequired = 'Додайте щонайменше одне фото товару.';
const categoryOptions = (Object.keys(categories) as ProductInput['category'][])
  .map((value) => ({ value, label: categories[value] }));
const requiredTextFields = ['name', 'color', 'description', 'composition', 'fit'] as const;
const validHex = new RegExp(`^${colorPattern}$`);
const disclosureAnimations = new WeakMap<HTMLDetailsElement, { animation: Animation; opening: boolean }>();

function setDisclosureOpen(details: HTMLDetailsElement, open: boolean) {
  const running = disclosureAnimations.get(details);
  if (running) {
    disclosureAnimations.delete(details);
    running.animation.cancel();
    details.removeAttribute('data-animating');
  }
  details.open = open;
}

function animateDisclosure(event: MouseEvent<HTMLElement>) {
  const summary = event.currentTarget;
  const details = summary.closest('details');
  if (!details) return;
  const running = disclosureAnimations.get(details);
  const opening = !(running?.opening ?? details.open);
  if (typeof details.animate !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    if (running) {
      event.preventDefault();
      setDisclosureOpen(details, opening);
    }
    return;
  }

  event.preventDefault();
  const start = details.getBoundingClientRect().height;
  // Keep the contents available for measurement and for the closing animation.
  setDisclosureOpen(details, true);
  const end = (opening ? details : summary).getBoundingClientRect().height;
  details.setAttribute('data-animating', '');
  const animation = details.animate([
    { height: `${start}px` },
    { height: `${end}px` },
  ], { duration: 180, easing: 'ease', fill: 'forwards' });
  disclosureAnimations.set(details, { animation, opening });
  animation.onfinish = () => {
    if (disclosureAnimations.get(details)?.animation === animation) setDisclosureOpen(details, opening);
  };
}

function revealField(field: HTMLElement) {
  const details = field.closest('details');
  if (details) setDisclosureOpen(details, true);
}

function mergeUnchanged(draft: ProductInput, initial: AdminProduct, latest: AdminProduct) {
  const baseline = { ...initial, sizes: sizes.filter((size) => initial.sizes.includes(size)) };
  const input = { ...draft };

  function keepLatest<Field extends keyof ProductInput>(field: Field) {
    // The photo pair is handled together. Omitting modelId preserves the server association.
    if (field === 'image' || field === 'images' || field === 'modelId') return;
    if (JSON.stringify(draft[field]) === JSON.stringify(baseline[field])) input[field] = latest[field];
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

const draftMessages = {
  empty: 'Зміни зберігатимуться в цьому браузері.',
  restored: 'Чернетку відновлено з цього браузера.',
  saved: 'Чернетку збережено в цьому браузері.',
  conflict: 'В іншій вкладці є новіша версія. Зміни в цій формі не збережено.',
  unavailable: 'Не вдалося зберегти чернетку в цьому браузері.',
};

export function ProductEditor({ product, latest, modelId, models, onCancel, onSaved }: Props) {
  const title = useRef<HTMLHeadingElement>(null);
  const photosCard = useRef<HTMLElement>(null);
  const pending = useRef<AbortController | null>(null);
  const failedField = useRef<HTMLElement | null>(null);
  const photosBusy = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const continueButton = useRef<HTMLButtonElement>(null);
  const fieldId = useId();
  const [initial] = useState(() => initialProductFields(product, modelId));
  const [fields, setFields] = useState(initial.fields);
  const currentFields = useRef(initial.fields);
  const lastStoredDraft = useRef(initial.stored);
  const [draftStatus, setDraftStatus] = useState<keyof typeof draftMessages>(
    initial.unavailable ? 'unavailable' : initial.stored ? 'restored' : 'empty',
  );
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const { name, selectedModel, category, photos } = fields;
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

  function persistDraft(next: string | null): DraftStorageResult {
    const result = writeProductDraft(modelId, lastStoredDraft.current, next);
    if (result === 'saved') lastStoredDraft.current = next;
    setDraftStatus(result);
    return result;
  }

  function update<Field extends keyof ProductFields>(field: Field, value: ProductFields[Field]) {
    if (currentFields.current[field] === value) return;
    const next = { ...currentFields.current, [field]: value };
    currentFields.current = next;
    setFields(next);
    if (!product) persistDraft(JSON.stringify(next));
  }

  function cancel() {
    const confirmation = dialog.current;
    if (product || !confirmation || (fields === initial.fields && !initial.stored && !photosBusy.current)) {
      onCancel();
      return;
    }
    if (typeof confirmation.showModal === 'function') confirmation.showModal();
    else confirmation.open = true;
    continueButton.current?.focus();
  }

  function continueEditing() {
    const confirmation = dialog.current;
    if (typeof confirmation?.close === 'function') confirmation.close();
    else if (confirmation) confirmation.open = false;
    cancelButton.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || photosBusy.current || dialog.current?.open) return;
    const form = event.currentTarget;

    function fail(message: string, field: HTMLElement | null | undefined) {
      setError(message);
      if (field) {
        revealField(field);
        field.focus();
      }
    }

    const draft = currentFields.current;
    if (!draft.category) {
      fail(categoryRequired, document.getElementById(`${fieldId}-category`));
      return;
    }

    const initialPhotos = initial.fields.photos;
    const photosChanged = draft.photos.length !== initialPhotos.length ||
      draft.photos.some((path, index) => path !== initialPhotos[index]);
    const sourcePhotos = product && !photosChanged ? latest ?? product : undefined;
    const inputPhotos = sourcePhotos
      ? { image: sourcePhotos.image, images: sourcePhotos.images }
      : { image: draft.photos[0] ?? '', images: draft.photos.slice(1) };
    const proposed: ProductInput = {
      name: draft.name.trim(),
      slug: draft.slug.trim(),
      category: draft.category,
      price: Number(draft.price),
      color: draft.color.trim(),
      colorHex: draft.colorHex.trim(),
      ...inputPhotos,
      description: draft.description.trim(),
      composition: draft.composition.trim(),
      fit: draft.fit.trim(),
      sizes: sizes.filter((size) => draft.sizes.includes(size)),
      tag: draft.tag.trim() || undefined,
      active: draft.active,
      modelId: draft.selectedModel && draft.selectedModel !== product?.modelId ? draft.selectedModel : undefined,
    };
    const input = product && latest ? mergeUnchanged(proposed, product, latest) : proposed;

    const blank = requiredTextFields.find((field) => !input[field]);
    if (blank) {
      fail('Заповніть усі обов’язкові текстові поля.', form.querySelector<HTMLElement>(`[name="${blank}"]`));
      return;
    }
    if (!input.sizes.length) {
      fail('Оберіть принаймні один розмір.', form.querySelector<HTMLInputElement>('[name="sizes"]'));
      return;
    }

    const gallery = input.images ?? [];
    if (!isImagePath(input.image) || gallery.length > maxGalleryImages ||
        gallery.some((path) => !isImagePath(path)) || new Set(gallery).size !== gallery.length) {
      fail(photoRequired, photosCard.current?.querySelector<HTMLElement>('button:not(:disabled)') ?? photosCard.current);
      return;
    }

    const request: ProductCreateInput = product ? input : {
      ...input,
      initialStock: input.sizes.map((size) => ({ size, physical: Number(draft.stock[size] ?? '0') })),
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
      if (!controller.signal.aborted) {
        if (!product) writeProductDraft(modelId, lastStoredDraft.current, null);
        onSaved(saved);
      }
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
              <h1 id="vf-catalog-editor-title" tabIndex={-1} ref={title}>{name.trim() || 'Додати товар'}</h1>
              <span className="vf-product-status">Чернетка</span>
            </>
          )}
        </div>
        <div className="vf-product-actions">
          <Button ref={cancelButton} variant="danger" icon="close" disabled={saving} onClick={cancel}>Скасувати</Button>
          <Button type="submit" icon="check" disabled={saving || uploading} variant="primary">
            {saving ? 'Зберігаємо…' : 'Зберегти товар'}
          </Button>
        </div>
      </header>
      {!product && <p role="status" className="vf-product-draft-status">{draftMessages[draftStatus]}</p>}
      {error && error !== photoRequired && <p role="alert" className="vf-product-feedback">{error}</p>}
      <fieldset disabled={saving} className="vf-product-fields">
        <section className="vf-product-card vf-product-model" aria-labelledby={`${fieldId}-model-title`}>
          <h2 id={`${fieldId}-model-title`}>Модель і ціна</h2>
          <div className="vf-product-field">
            <FieldLabel htmlFor={`${fieldId}-name`} help="Назва з’явиться в каталозі й на сторінці товару.">
              Назва товару
            </FieldLabel>
            <Input id={`${fieldId}-name`} name="name" value={name} placeholder="Худі ZIP" maxLength={120}
              onChange={(event) => update('name', event.target.value)} required />
          </div>
          <div className="vf-product-category-price">
            <Select inputId={`${fieldId}-category`} label="Категорія" name="category" value={category}
              help="Категорія визначає, у якому розділі каталогу з’явиться товар."
              options={categoryOptions} placeholder="Оберіть категорію" required
              invalid={error === categoryRequired} disabled={saving}
              onChange={(value) => {
                update('category', value);
                if (error === categoryRequired) setError('');
              }} />
            <div className="vf-product-field">
              <FieldLabel htmlFor={`${fieldId}-price`} help="Вкажіть роздрібну ціну в гривнях цілим числом.">
                Ціна, ₴
              </FieldLabel>
              {product ? (
                <NumberInput id={`${fieldId}-price`} name="price" min={0} max={maxPrice}
                  step={1} value={fields.price} placeholder="2490" onValueChange={(value) => update('price', value)} required />
              ) : (
                <Input id={`${fieldId}-price`} name="price" type="number" min={0} max={maxPrice}
                  step={1} value={fields.price} placeholder="2490"
                  onChange={(event) => update('price', event.target.value)} required />
              )}
            </div>
          </div>
          <details className="vf-product-disclosure vf-product-model-details">
            <summary className="vf-summary" onClick={animateDisclosure}>
              Деталі моделі <Icon name="chevron" />
            </summary>
            <div className="vf-product-detail-fields">
              <Select inputId={`${fieldId}-model`} label="Модель" value={selectedModel} options={modelOptions}
                help="Оберіть наявну модель, щоб додати до неї колір, або створіть окрему модель."
                placeholder="Наприклад, Худі ZIP" onChange={(value) => update('selectedModel', value)} disabled={saving} />
              <div className="vf-product-field">
                <FieldLabel htmlFor={`${fieldId}-slug`}
                  help="Унікальна частина адреси товару. Використовуйте малі латинські літери, цифри та дефіси.">
                  URL-ідентифікатор
                </FieldLabel>
                <Input id={`${fieldId}-slug`} name="slug" autoCapitalize="off" spellCheck={false}
                  value={fields.slug} placeholder="hoodie-zip" maxLength={100} pattern={slugPattern}
                  onChange={(event) => update('slug', event.target.value)}
                  title="Малі латинські літери, цифри й дефіси між словами" required />
              </div>
            </div>
          </details>
        </section>

        <section ref={photosCard} tabIndex={-1} className="vf-product-card vf-product-photo-card"
          aria-labelledby={`${fieldId}-photo-title`} aria-describedby={error === photoRequired ? `${fieldId}-photo-error` : undefined}>
          <h2 id={`${fieldId}-photo-title`}>Фото</h2>
          {error === photoRequired && <p id={`${fieldId}-photo-error`} role="alert" className="vf-product-feedback">{error}</p>}
          <ProductPhotos photos={photos} onChange={(value) => {
            update('photos', value);
            if (error === photoRequired && value.length) setError('');
          }} onBusyChange={(busy) => {
            photosBusy.current = busy;
            setUploading(busy);
          }} />
        </section>

        <section className="vf-product-card vf-product-colors" aria-labelledby={`${fieldId}-color-title`}>
          <h2 id={`${fieldId}-color-title`}>Колір і розміри</h2>
          <div className="vf-product-color-control">
            <div className="vf-product-field">
              <FieldLabel htmlFor={`${fieldId}-color`} help="Назва кольору, яку побачать покупці на вітрині.">Колір</FieldLabel>
              <Input id={`${fieldId}-color`} name="color" value={fields.color} placeholder="Графітовий" maxLength={80}
                onChange={(event) => update('color', event.target.value)} required />
            </div>
            <div className="vf-product-field">
              <FieldLabel htmlFor={`${fieldId}-color-hex`} help="Код кольору у форматі #RRGGBB для зразка на вітрині.">
                HEX-код кольору
              </FieldLabel>
              <div className="vf-product-hex-control">
                <span className="vf-product-swatch" aria-hidden="true"
                  style={validHex.test(fields.colorHex) ? { background: fields.colorHex } : undefined} />
                <Input id={`${fieldId}-color-hex`} name="colorHex" placeholder="#20201F" value={fields.colorHex}
                  onChange={(event) => update('colorHex', event.target.value)}
                  autoCapitalize="off" spellCheck={false} pattern={colorPattern} maxLength={7}
                  title="Введіть HEX-код у форматі #RRGGBB" required />
              </div>
            </div>
          </div>
          <fieldset className="vf-product-size-field">
            <legend>
              Розміри <FieldHelp name="Розміри" text="Позначте всі розміри, у яких випускається цей колір." />
            </legend>
            <div className="vf-product-sizes">
              {sizes.map((size) => (
                <Choice key={size} name="sizes" value={size} checked={fields.sizes.includes(size)}
                  onChange={(event) => {
                    const selected = currentFields.current.sizes;
                    update('sizes', event.target.checked ? [...selected, size] : selected.filter((value) => value !== size));
                  }}>
                  {size}
                </Choice>
              ))}
            </div>
          </fieldset>
          {!product && fields.sizes.length > 0 && (
            <fieldset className="vf-product-stock">
              <legend>
                Доступна кількість <FieldHelp name="Доступна кількість"
                  text="Початковий залишок для вибраних розмірів. За замовчуванням у кожного розміру 0 одиниць." />
              </legend>
              <div className="vf-product-stock-fields">
                {sizes.filter((size) => fields.sizes.includes(size)).map((size) => (
                  <div className="vf-product-field" key={size}>
                    <FieldLabel htmlFor={`${fieldId}-stock-${size}`}
                      help={`Кількість одиниць розміру ${size}, які є в наявності.`}>{size}</FieldLabel>
                    <Input id={`${fieldId}-stock-${size}`} name={`stock-${size}`} aria-label={`Доступно, ${size}`}
                      type="number" min={0} max={maxInitialStock} step={1} value={fields.stock[size] ?? '0'} placeholder="0"
                      onChange={(event) => update('stock', { ...currentFields.current.stock, [size]: event.target.value })}
                      onBlur={(event) => {
                        if (!event.currentTarget.value && !event.currentTarget.validity.badInput) {
                          update('stock', { ...currentFields.current.stock, [size]: '0' });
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
            <FieldLabel htmlFor={`${fieldId}-description`}
              help="Коротко опишіть виріб, матеріал і помітні особливості.">
              Короткий опис
            </FieldLabel>
            <Textarea id={`${fieldId}-description`} name="description" rows={4} value={fields.description}
              placeholder="Худі на блискавці з м’якого футера." onChange={(event) => update('description', event.target.value)}
              maxLength={1000} required />
          </div>
          <div className="vf-product-field">
            <FieldLabel help="У цьому розділі вкажіть склад і посадку, а за потреби додайте позначку.">
              Повний опис
            </FieldLabel>
            <details className="vf-product-disclosure vf-product-full-description">
              <summary className="vf-summary" onClick={animateDisclosure}>
                <span className="vf-product-open-label">Розгорнути</span>
                <span className="vf-product-close-label">Згорнути</span>
                <Icon name="chevron" />
              </summary>
              <div className="vf-product-detail-fields">
                <div className="vf-product-field">
                  <FieldLabel htmlFor={`${fieldId}-composition`} help="Перелічіть матеріали та зазначте частку кожного з них.">
                    Склад
                  </FieldLabel>
                  <Textarea id={`${fieldId}-composition`} name="composition" rows={2} value={fields.composition}
                    placeholder="80% бавовна, 20% поліестер" onChange={(event) => update('composition', event.target.value)}
                    maxLength={500} required />
                </div>
                <div className="vf-product-field">
                  <FieldLabel htmlFor={`${fieldId}-fit`} help="Опишіть крій і те, як виріб сидить на фігурі.">
                    Посадка
                  </FieldLabel>
                  <Textarea id={`${fieldId}-fit`} name="fit" rows={2} value={fields.fit}
                    placeholder="Вільна посадка, спущене плече." onChange={(event) => update('fit', event.target.value)}
                    maxLength={500} required />
                </div>
                <div className="vf-product-field">
                  <FieldLabel htmlFor={`${fieldId}-tag`} help="Необов’язковий короткий напис у картці товару.">Позначка</FieldLabel>
                  <Input id={`${fieldId}-tag`} name="tag" value={fields.tag} placeholder="Новинка" maxLength={60}
                    onChange={(event) => update('tag', event.target.value)} />
                </div>
              </div>
            </details>
          </div>
          <div className="vf-product-publication">
            <FieldLabel htmlFor={`${fieldId}-active`}
              help="Якщо увімкнути перемикач, товар з’явиться на вітрині після збереження товару.">
              Опублікувати на вітрині
            </FieldLabel>
            <span className="vf-choice vf-choice-switch">
              <input type="checkbox" role="switch" id={`${fieldId}-active`} name="active" checked={fields.active}
                onChange={(event) => update('active', event.target.checked)} />
            </span>
          </div>
        </section>
      </fieldset>
      {!product && (
        <dialog ref={dialog} className="vf-product-draft-dialog" aria-labelledby={`${fieldId}-draft-dialog-title`}
          onCancel={(event) => { event.preventDefault(); continueEditing(); }}>
          <h2 id={`${fieldId}-draft-dialog-title`}>Вийти з чернетки?</h2>
          <p>Збережену чернетку можна відкрити знову в цьому браузері.</p>
          {uploading && <p role="status">Дочекайтеся завантаження всіх фото, щоб зберегти їх у чернетці.</p>}
          {(draftStatus === 'conflict' || draftStatus === 'unavailable') && (
            <p role="alert">{draftMessages[draftStatus]}</p>
          )}
          <div className="vf-product-dialog-actions">
            <Button ref={continueButton} onClick={continueEditing}>Продовжити редагування</Button>
            {draftStatus === 'conflict' || draftStatus === 'unavailable' ? (
              <Button onClick={onCancel}>Вийти без незбережених змін</Button>
            ) : (
              <Button onClick={() => { if (persistDraft(null) === 'saved') onCancel(); }}>Видалити чернетку</Button>
            )}
            <Button variant="primary" disabled={uploading} onClick={() => {
              if (!photosBusy.current && persistDraft(JSON.stringify(currentFields.current)) === 'saved') onCancel();
            }}>Вийти й зберегти чернетку</Button>
          </div>
        </dialog>
      )}
    </form>
  );
}
