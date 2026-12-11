export const categories = {
  tees: 'Футболки',
  sweats: 'Світшоти',
  denim: 'Денім',
  outerwear: 'Верхній одяг',
  knit: 'Трикотаж',
};

export const sizes = ['XS', 'S', 'M', 'L', 'XL'] as const;
export const slugPattern = '[a-z0-9]+(?:-[a-z0-9]+)*';
export const colorPattern = '#[0-9a-fA-F]{6}';
export const maxPrice = 1_000_000;
export const imagePath =
  /^\/images\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.(?:avif|gif|jpe?g|png|webp)$/;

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
  sizes: (typeof sizes)[number][];
  tag?: string;
  active: boolean;
}

export interface AdminProduct extends ProductInput {
  id: string;
}
