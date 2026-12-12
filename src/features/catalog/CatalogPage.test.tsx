// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { AdminRevisions, initialAdminRevisions } from '../../shared/api/adminRevisions';
import { CatalogPage } from './CatalogPage';
import type { CatalogSnapshot, ProductInput } from './catalog';

const common = {
  name: 'Футболка', category: 'tees', price: 950, modelId: 'tee',
  image: '/images/tee.webp', description: 'Опис', composition: 'Бавовна', fit: 'Вільна',
  active: true,
} as const;
const catalog: CatalogSnapshot = {
  models: [{ id: 'tee', name: 'Спільна модель', measurements: [] }],
  items: [
    { ...common, id: 'vf-tee-02', slug: 'white', color: 'Білий', colorHex: '#ffffff', sizes: ['M'] },
    { ...common, id: 'vf-tee-01', slug: 'black', color: 'Чорний', colorHex: '#222222', sizes: ['M', 'L'] },
  ],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function fillZipBasics(user: UserEvent) {
  await user.click(await screen.findByRole('button', { name: 'Додати товар' }));
  await user.type(screen.getByLabelText('Назва товару'), 'ZIP');
  await user.click(screen.getByRole('combobox', { name: /^Категорія/ }));
  await user.click(screen.getByRole('option', { name: 'Верхній одяг' }));
  await user.type(screen.getByLabelText('Ціна, ₴'), '2400');
  await user.type(screen.getByLabelText('Колір'), 'Сірий');
  await user.type(screen.getByLabelText('HEX-код кольору'), '#888888');
  await user.type(screen.getByLabelText('Короткий опис'), 'Кофта на блискавці');
  await user.click(screen.getByRole('button', { name: 'Додати обкладинку' }));
  const cover = screen.getByLabelText('Шлях до обкладинки');
  expect(document.activeElement).toBe(cover);
  await user.paste('/images/zip/front.webp');
}

it('creates a draft ZIP with photo paths and initial stock only for selected sizes', async () => {
  const zip: ProductInput = {
    slug: 'zip', name: 'ZIP', category: 'outerwear', price: 2400,
    color: 'Сірий', colorHex: '#888888', sizes: ['M', 'L'],
    image: '/images/zip/front.webp', images: ['/images/zip/back.webp'],
    description: 'Кофта на блискавці', composition: 'Бавовна', fit: 'Вільна', active: false,
  };
  const created = { ...zip, id: 'vf-zip-01' };
  let items = [...catalog.items];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url !== '/api/admin/catalog') return new Response(null, { status: 404 });
    if (init?.method === 'POST') {
      items = [...items, created];
      return Response.json(created, { status: 201 });
    }
    return Response.json({ ...catalog, items });
  });
  vi.stubGlobal('fetch', fetch);
  const user = userEvent.setup();
  render(<CatalogPage />);
  await fillZipBasics(user);
  expect(screen.getByRole('heading', { name: 'Додати товар', level: 1 })).toBeTruthy();
  expect(screen.getByText('Чернетка')).toBeTruthy();
  const slug = screen.getByLabelText('URL-ідентифікатор');
  await user.click(screen.getByText('Деталі моделі'));
  await user.type(slug, 'zip');
  await user.click(screen.getByText('Розгорнути'));
  await user.type(screen.getByLabelText('Склад'), zip.composition);
  await user.type(screen.getByLabelText('Посадка'), zip.fit);

  await user.click(screen.getByRole('button', { name: /Додати фото/ }));
  const gallery = screen.getByLabelText('Шлях до фото 1');
  expect(document.activeElement).toBe(gallery);
  await user.paste('/images/zip/back.webp');
  expect(screen.getByRole('button', { name: 'Змінити обкладинку' }).querySelector('img')?.getAttribute('src'))
    .toBe(zip.image);
  expect(screen.getByRole('button', { name: 'Змінити фото 1' }).querySelector('img')?.getAttribute('src'))
    .toBe('/images/zip/back.webp');

  await user.click(screen.getByRole('checkbox', { name: 'L' }));
  await user.click(screen.getByRole('checkbox', { name: 'M' }));
  const stockMedium = screen.getByLabelText<HTMLInputElement>('Доступно, M');
  expect(stockMedium.value).toBe('0');
  await user.clear(stockMedium);
  await user.type(stockMedium, '8');
  expect(screen.getByLabelText<HTMLInputElement>('Доступно, L').value).toBe('0');
  const small = screen.getByRole('checkbox', { name: 'S' });
  await user.click(small);
  const stockSmall = screen.getByLabelText('Доступно, S');
  await user.clear(stockSmall);
  await user.type(stockSmall, '4');
  await user.click(small);
  expect(screen.queryByLabelText('Доступно, S')).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Зберегти товар' }));
  await screen.findByText('Колір «Сірий» збережено.');
  const posts = fetch.mock.calls.filter(([url, init]) => url === '/api/admin/catalog' && init?.method === 'POST');
  expect(posts).toHaveLength(1);
  expect(JSON.parse(String(posts[0][1]?.body))).toEqual({
    ...zip,
    initialStock: [{ size: 'M', physical: 8 }, { size: 'L', physical: 0 }],
  });
});

it('reveals required ZIP fields inside collapsed sections and blocks an incomplete submission', async () => {
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => Response.json(catalog));
  vi.stubGlobal('fetch', fetch);
  const user = userEvent.setup();
  render(<CatalogPage />);
  await fillZipBasics(user);
  await user.click(screen.getByRole('checkbox', { name: 'M' }));
  const save = screen.getByRole('button', { name: 'Зберегти товар' });
  const slug = screen.getByLabelText('URL-ідентифікатор');
  const composition = screen.getByLabelText<HTMLTextAreaElement>('Склад');
  const details = slug.closest('details');
  const fullDescription = composition.closest('details');
  expect(details?.open).toBe(false);
  expect(fullDescription?.open).toBe(false);

  await user.click(save);
  expect(details?.open).toBe(true);
  expect(fullDescription?.open).toBe(true);
  expect(fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);

  await user.type(slug, 'zip');
  await user.type(composition, ' ');
  await user.type(screen.getByLabelText('Посадка'), 'Вільна');
  await user.click(screen.getByText('Згорнути'));
  expect(fullDescription?.open).toBe(false);
  await user.click(save);
  expect(fullDescription?.open).toBe(true);
  expect(document.activeElement).toBe(composition);
  expect(screen.getByRole('alert').textContent).toBe('Заповніть усі обов’язкові текстові поля.');
  expect(fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
});

it('groups colors, saves shared measurements and preserves a count through live updates and a 409', async () => {
  let position = { size: 'M', physical: null as number | null, reserved: 0, available: 0, version: 0 };
  let model = catalog.models?.[0];
  const writes: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH' && url === '/api/admin/catalog/models/tee') {
      const input = JSON.parse(String(init.body));
      model = { id: 'tee', ...input };
      return Response.json(model);
    }
    if (url === '/api/admin/catalog') return Response.json({ items: catalog.items, models: [model] });
    if (url === '/api/admin/inventory/vf-tee-02') return Response.json({ items: [position] });
    if (url === '/api/admin/inventory/vf-tee-02/M' && init?.method === 'PATCH') {
      const change = JSON.parse(String(init.body));
      writes.push(change);
      if (change.expectedVersion !== position.version) return new Response(null, { status: 409 });
      position = { ...position, physical: change.physical, version: position.version + 1 };
      return Response.json(position);
    }
    return new Response(null, { status: 404 });
  }));
  const user = userEvent.setup();
  const page = (revision: number) => (
    <AdminRevisions.Provider value={{ ...initialAdminRevisions, 'catalog.changed': revision }}>
      <CatalogPage />
    </AdminRevisions.Provider>
  );
  const { rerender } = render(page(0));
  await user.click(await screen.findByRole('button', { name: 'Спільна модель' }));
  expect(screen.getByText('Білий')).toBeTruthy();
  expect(screen.getByText('Чорний')).toBeTruthy();
  const width = screen.getByLabelText<HTMLInputElement>('Ширина, M, см');
  await user.type(width, '47.5');
  rerender(page(1));
  await user.type(screen.getByLabelText('Довжина, M, см'), '62');
  expect(width.value).toBe('47.5');
  await user.click(screen.getByRole('button', { name: 'Зберегти модель' }));
  await screen.findByText('Модель «Спільна модель» збережено.');
  expect(model?.measurements).toEqual([{ size: 'M', widthCm: 47.5, lengthCm: 62 }]);

  await user.click(screen.getByRole('button', { name: 'Залишки, Білий' }));
  await screen.findByText('Не налаштовано');
  const input = screen.getByLabelText<HTMLInputElement>('Фізична кількість, M');
  await user.type(input, '2');
  position = { ...position, physical: 0, reserved: 1, version: 1 };
  await user.click(screen.getByRole('button', { name: 'Зберегти залишок, M' }));
  await screen.findByText('Нестача');
  expect(writes).toEqual([{ physical: 2, expectedVersion: 0 }]);
  expect(input.value).toBe('2');

  position = { ...position, reserved: 2, version: 2 };
  rerender(page(2));
  await waitFor(() => expect(screen.getByRole('cell', { name: '2' })).toBeTruthy());
  await user.click(screen.getByRole('button', { name: 'Підтвердити перегляд змін (M)' }));
  expect(document.activeElement).toBe(input);
  await user.click(screen.getByRole('button', { name: 'Зберегти залишок, M' }));
  await screen.findByText('Залишок M збережено.');
  expect(writes.at(-1)).toEqual({ physical: 2, expectedVersion: 2 });
});

it('saves an edited price while keeping a concurrent change to photos and visibility', async () => {
  const original = catalog.items[0];
  let latest = original;
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/admin/catalog/vf-tee-02' && init?.method === 'PATCH') {
      return Response.json({ ...latest, ...JSON.parse(String(init.body)) });
    }
    return Response.json({ ...catalog, items: [latest, catalog.items[1]] });
  });
  vi.stubGlobal('fetch', fetch);
  const user = userEvent.setup();
  const page = (revision: number) => (
    <AdminRevisions.Provider value={{ ...initialAdminRevisions, 'catalog.changed': revision }}>
      <CatalogPage />
    </AdminRevisions.Provider>
  );
  const { rerender } = render(page(0));
  await user.click(await screen.findByRole('button', { name: 'Спільна модель' }));
  await user.click(screen.getByRole('button', { name: 'Редагувати колір Білий' }));
  const price = screen.getByLabelText<HTMLInputElement>('Ціна, ₴');
  await user.clear(price);
  await user.type(price, '1000');

  latest = { ...original, active: false, images: ['/images/new-photo.webp'] };
  rerender(page(1));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  await user.click(screen.getByRole('button', { name: 'Зберегти товар' }));
  await screen.findByText('Колір «Білий» збережено.');
  const patch = fetch.mock.calls.find(([path, init]) => path === '/api/admin/catalog/vf-tee-02' && init?.method === 'PATCH');
  const body = JSON.parse(String(patch?.[1]?.body));
  expect(body).toMatchObject({
    price: 1000, active: false, images: ['/images/new-photo.webp'],
  });
  expect(body).not.toHaveProperty('initialStock');
});
