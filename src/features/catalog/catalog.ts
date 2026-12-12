export const categories = {
  tees: 'Футболки',
  sweats: 'Світшоти',
  denim: 'Денім',
  outerwear: 'Верхній одяг',
  knit: 'Трикотаж',
};

export const sizes = ['XS', 'S', 'M', 'L', 'XL'] as const;
export type Size = (typeof sizes)[number];
export const slugPattern = '[a-z0-9]+(?:-[a-z0-9]+)*';
export const colorPattern = '#[0-9a-fA-F]{6}';
export const maxPrice = 1_000_000;
export const maxInitialStock = 2_147_483_647;
export const maxGalleryImages = 8;
export const maxImagePathLength = 240;
const legacyImagePath =
  /^\/images\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.(?:avif|gif|jpe?g|png|webp)$/;
const uploadedImagePath =
  /^\/api\/catalog-images\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.webp$/;

export function isImagePath(path: string) {
  return path.length <= maxImagePathLength && (legacyImagePath.test(path) || uploadedImagePath.test(path));
}

export function uniqueProductPhotos(paths: readonly unknown[]) {
  const valid = paths.filter((path): path is string => typeof path === 'string' && isImagePath(path));
  return [...new Set(valid)].slice(0, maxGalleryImages + 1);
}

export interface ProductInput {
  slug: string;
  name: string;
  category: keyof typeof categories;
  price: number;
  color: string;
  colorHex: string;
  image: string;
  images?: string[];
  description: string;
  composition: string;
  fit: string;
  sizes: Size[];
  tag?: string;
  active: boolean;
  modelId?: string;
}

export interface ProductCreateInput extends ProductInput {
  initialStock?: { size: Size; physical: number }[];
}

export interface AdminProduct extends ProductInput {
  id: string;
  modelName?: string;
  measurements?: SizeMeasurement[];
}

export interface SizeMeasurement {
  size: Size;
  widthCm: number;
  lengthCm: number;
}

export interface CatalogModel {
  id: string;
  name: string;
  measurements: SizeMeasurement[];
}

export interface CatalogSnapshot {
  items: AdminProduct[];
  models?: CatalogModel[];
}
