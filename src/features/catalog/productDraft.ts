import { categories, sizes, uniqueProductPhotos, type AdminProduct, type ProductInput, type Size } from './catalog';

export interface ProductFields {
  name: string;
  slug: string;
  category: ProductInput['category'] | '';
  price: string;
  color: string;
  colorHex: string;
  photos: string[];
  description: string;
  composition: string;
  fit: string;
  sizes: Size[];
  stock: Partial<Record<Size, string>>;
  tag: string;
  active: boolean;
  selectedModel: string;
}

export type DraftStorageResult = 'saved' | 'conflict' | 'unavailable';

function draftKey(modelId?: string) {
  return `vf-crm:product-draft:v1:${modelId ? `color:${modelId}` : 'new'}`;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function restoreDraft(value: unknown, defaults: ProductFields): ProductFields {
  const draft = record(value);
  const asText = (key: keyof ProductFields, fallback = '') =>
    typeof draft[key] === 'string' ? draft[key] : fallback;
  const category = asText('category');
  const selectedSizes = Array.isArray(draft.sizes) ? draft.sizes : [];
  const stock = record(draft.stock);
  const restoredStock: ProductFields['stock'] = {};
  for (const size of sizes) {
    if (typeof stock[size] === 'string') restoredStock[size] = stock[size];
  }
  return {
    name: asText('name'),
    slug: asText('slug'),
    category: Object.hasOwn(categories, category) ? category as ProductInput['category'] : '',
    price: asText('price'),
    color: asText('color'),
    colorHex: asText('colorHex'),
    photos: Array.isArray(draft.photos) ? uniqueProductPhotos(draft.photos) : [],
    description: asText('description'),
    composition: asText('composition'),
    fit: asText('fit'),
    sizes: sizes.filter((size) => selectedSizes.includes(size)),
    stock: restoredStock,
    tag: asText('tag'),
    active: draft.active === true,
    selectedModel: asText('selectedModel', defaults.selectedModel),
  };
}

export function initialProductFields(product?: AdminProduct, modelId?: string) {
  const fields: ProductFields = {
    name: product?.name ?? '',
    slug: product?.slug ?? '',
    category: product?.category ?? '',
    price: product ? String(product.price) : '',
    color: product?.color ?? '',
    colorHex: product?.colorHex ?? '',
    photos: uniqueProductPhotos([product?.image, ...(product?.images ?? [])]),
    description: product?.description ?? '',
    composition: product?.composition ?? '',
    fit: product?.fit ?? '',
    sizes: product?.sizes ?? [],
    stock: {},
    tag: product?.tag ?? '',
    active: product?.active ?? false,
    selectedModel: modelId ?? product?.modelId ?? '',
  };
  if (product) return { fields, stored: null, unavailable: false };

  let stored: string | null;
  try {
    stored = window.localStorage.getItem(draftKey(modelId));
  } catch {
    return { fields, stored: null, unavailable: true };
  }
  if (stored) {
    try {
      return { fields: restoreDraft(JSON.parse(stored), fields), stored, unavailable: false };
    } catch {
      // Replace an unreadable draft on the first edit.
    }
  }
  return { fields, stored, unavailable: false };
}

export function writeProductDraft(modelId: string | undefined, previous: string | null, next: string | null): DraftStorageResult {
  try {
    const key = draftKey(modelId);
    if (window.localStorage.getItem(key) !== previous) return 'conflict';
    if (next === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, next);
    return 'saved';
  } catch {
    return 'unavailable';
  }
}

const historyField = 'vfCrmProductDraft';

export function readProductDraftContext(): { modelId?: string } | undefined {
  const marker = record(window.history.state)[historyField];
  const modelId = typeof marker === 'string' && marker ? marker : undefined;
  if (marker !== null && !modelId) return undefined;
  try {
    return window.localStorage.getItem(draftKey(modelId)) === null ? undefined : { modelId };
  } catch {
    return undefined;
  }
}

export function setProductDraftContext(context?: { modelId?: string }) {
  const state = { ...record(window.history.state) };
  if (context) state[historyField] = context.modelId ?? null;
  else delete state[historyField];
  window.history.replaceState(state, '');
}
