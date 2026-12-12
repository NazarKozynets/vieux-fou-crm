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
const uploadedCover = '/api/catalog-images/a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11.webp';
const legacyGallery = '/images/zip/back.webp';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/catalog');
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mockPhotoPreparation() {
  vi.stubGlobal('createImageBitmap', async () => ({ width: 60, height: 90, close() {} }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage() {},
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
    callback(new Blob(['image'], { type: 'image/webp' }));
  });
}

async function uploadPhotos(user: UserEvent, ...names: string[]) {
  const region = screen.getByRole('region', { name: 'Фото' });
  const input = region.querySelector<HTMLInputElement>('input[type="file"]')!;
  await user.upload(input, names.map((name) => new File(['image'], name, { type: 'image/png' })));
}

async function choose(user: UserEvent, name: RegExp, option: string) {
  await user.click(screen.getByRole('combobox', { name }));
  await user.click(screen.getByRole('option', { name: option }));
}

async function fillZipBasics(user: UserEvent) {
  await user.click(await screen.findByRole('button', { name: 'Додати товар' }));
  expect(screen.getByRole('heading', { name: 'Додати товар', level: 1 })).toBeTruthy();
  await user.type(screen.getByLabelText('Назва товару'), 'ZIP');
  expect(screen.getByRole('heading', { name: 'ZIP', level: 1 })).toBeTruthy();
  await choose(user, /^Категорія/, 'Верхній одяг');
  await user.type(screen.getByLabelText('Ціна, ₴'), '2400');
  await user.type(screen.getByLabelText('Колір'), 'Сірий');
  await user.type(screen.getByLabelText('HEX-код кольору'), '#888888');
  await user.type(screen.getByLabelText('Короткий опис'), 'Кофта на блискавці');
}

async function fillZipDetails(user: UserEvent) {
  await user.click(screen.getByText('Деталі моделі'));
  await user.type(screen.getByLabelText('URL-ідентифікатор'), 'zip');
  await user.click(screen.getByText('Розгорнути'));
  await user.type(screen.getByLabelText('Склад'), 'Бавовна');
  await user.type(screen.getByLabelText('Посадка'), 'Вільна');
}

it('creates a draft ZIP with photo paths and initial stock only for selected sizes', async () => {
  const zip: ProductInput = {
    slug: 'zip', name: 'ZIP', category: 'outerwear', price: 2400,
    color: 'Сірий', colorHex: '#888888', sizes: ['M', 'L'],
    image: uploadedCover, images: [legacyGallery],
    description: 'Кофта на блискавці', composition: 'Бавовна', fit: 'Вільна', active: false,
  };
  const created = { ...zip, id: 'vf-zip-01' };
  let items = [...catalog.items];
  let releaseCover: () => void = () => {};
  const coverUpload = new Promise<void>((resolve) => { releaseCover = resolve; });
  const uploadPaths = [uploadedCover, legacyGallery];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/admin/catalog-images') {
      const path = uploadPaths.shift();
      if (path === uploadedCover) await coverUpload;
      return Response.json({ path }, { status: 201 });
    }
    if (url !== '/api/admin/catalog') return new Response(null, { status: 404 });
    if (init?.method === 'POST') {
      items = [...items, created];
      return Response.json(created, { status: 201 });
    }
    return Response.json({ ...catalog, items });
  });
  mockPhotoPreparation();
  vi.stubGlobal('fetch', fetch);
  const user = userEvent.setup();
  const page = render(<CatalogPage />);
  await fillZipBasics(user);
  const previousHistoryEntry: unknown = window.history.state;
  expect(screen.getByText('Чернетка')).toBeTruthy();
  await fillZipDetails(user);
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

  const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Зберегти товар' });
  await uploadPhotos(user, 'cover.png', 'gallery.png');
  await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/admin/catalog-images', expect.objectContaining({
    method: 'POST',
  })));
  expect(save.disabled).toBe(true);
  await user.click(save);
  expect(fetch.mock.calls.some(([url, init]) => url === '/api/admin/catalog' && init?.method === 'POST')).toBe(false);
  await user.click(screen.getByRole('button', { name: 'Скасувати' }));
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Вийти й зберегти чернетку' }).disabled).toBe(true);
  expect(screen.getByText('Дочекайтеся завантаження всіх фото, щоб зберегти їх у чернетці.')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Продовжити редагування' }));
  releaseCover();
  expect((await screen.findByRole('button', { name: 'Фото 1, обкладинка' })).querySelector('img')?.getAttribute('src'))
    .toBe(uploadedCover);
  expect((await screen.findByRole('button', { name: 'Фото 2' })).querySelector('img')?.getAttribute('src'))
    .toBe(legacyGallery);
  await waitFor(() => expect(save.disabled).toBe(false));
  await user.click(save);
  await screen.findByText('Колір «Сірий» збережено.');
  const posts = fetch.mock.calls.filter(([url, init]) => url === '/api/admin/catalog' && init?.method === 'POST');
  expect(posts).toHaveLength(1);
  expect(JSON.parse(String(posts[0][1]?.body))).toEqual({
    ...zip,
    initialStock: [{ size: 'M', physical: 8 }, { size: 'L', physical: 0 }],
  });

  page.unmount();
  window.history.replaceState(previousHistoryEntry, '', '/catalog');
  render(<CatalogPage />);
  expect(screen.getByRole('heading', { name: 'Каталог', level: 1 })).toBeTruthy();
  await user.click(await screen.findByRole('button', { name: 'Додати товар' }));
  expect(screen.getByLabelText<HTMLInputElement>('Назва товару').value).toBe('');
  expect(screen.queryByText('Чернетку відновлено з цього браузера.')).toBeNull();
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

  await user.clear(composition);
  await user.type(composition, 'Бавовна');
  await user.click(save);
  expect(screen.getByRole('alert').textContent).toBe('Додайте щонайменше одне фото товару.');
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Додати фото' }));
  expect(fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
});

it('restores every edited product field after refresh and keeps a separate draft for a new color', async () => {
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/admin/catalog-images' && init?.method === 'POST') {
      return Response.json({ path: uploadedCover }, { status: 201 });
    }
    return Response.json(catalog);
  });
  mockPhotoPreparation();
  vi.stubGlobal('fetch', fetch);
  const user = userEvent.setup();
  const firstPage = render(<CatalogPage />);
  await fillZipBasics(user);
  await fillZipDetails(user);
  await choose(user, /^Модель/, 'Спільна модель');
  await user.type(screen.getByLabelText('Позначка'), 'Лімітована серія');
  await user.click(screen.getByRole('checkbox', { name: 'XL' }));
  await user.click(screen.getByRole('checkbox', { name: 'S' }));
  await user.clear(screen.getByLabelText('Доступно, XL'));
  await user.type(screen.getByLabelText('Доступно, XL'), '13');
  await user.click(screen.getByRole('switch', { name: 'Опублікувати на вітрині' }));
  await uploadPhotos(user, 'cover.png');
  await screen.findByRole('button', { name: 'Фото 1, обкладинка' });
  expect(screen.getByText('Чернетку збережено в цьому браузері.')).toBeTruthy();

  firstPage.unmount();
  render(<CatalogPage />);
  expect(screen.getByText('Чернетку відновлено з цього браузера.')).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'ZIP', level: 1 })).toBeTruthy();
  expect(screen.getByRole('combobox', { name: 'Категорія Верхній одяг' })).toBeTruthy();
  await user.click(screen.getByText('Деталі моделі'));
  await user.click(screen.getByText('Розгорнути'));
  await screen.findByRole('combobox', { name: 'Модель Спільна модель' });
  const expectedFields = {
    'Назва товару': 'ZIP',
    'URL-ідентифікатор': 'zip',
    'Ціна, ₴': '2400',
    Колір: 'Сірий',
    'HEX-код кольору': '#888888',
    'Короткий опис': 'Кофта на блискавці',
    Склад: 'Бавовна',
    Посадка: 'Вільна',
    Позначка: 'Лімітована серія',
    'Доступно, S': '0',
    'Доступно, XL': '13',
  };
  for (const [label, value] of Object.entries(expectedFields)) {
    expect(screen.getByLabelText<HTMLInputElement>(label).value).toBe(value);
  }
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'S' }).checked).toBe(true);
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'XL' }).checked).toBe(true);
  expect(screen.getByRole<HTMLInputElement>('switch', { name: 'Опублікувати на вітрині' }).checked).toBe(true);
  expect(screen.getByRole('img', { name: 'Обкладинка товару' }).getAttribute('src')).toBe(uploadedCover);

  await user.click(screen.getByRole('button', { name: 'Скасувати' }));
  expect(screen.getByRole('dialog', { name: 'Вийти з чернетки?' })).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Продовжити редагування' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Скасувати' }));
  await user.type(screen.getByLabelText('Назва товару'), ' 2');
  expect(screen.getByRole('heading', { name: 'ZIP 2', level: 1 })).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Скасувати' }));
  await user.click(screen.getByRole('button', { name: 'Вийти й зберегти чернетку' }));

  await user.click(screen.getByRole('button', { name: 'Спільна модель' }));
  await user.click(screen.getByRole('button', { name: 'Додати колір' }));
  expect(screen.getByLabelText<HTMLInputElement>('Назва товару').value).toBe('');
  expect(screen.getByRole<HTMLInputElement>('switch', { name: 'Опублікувати на вітрині' }).checked).toBe(false);
  await user.click(screen.getByText('Деталі моделі'));
  expect(screen.getByRole('combobox', { name: 'Модель Спільна модель' })).toBeTruthy();
  await user.type(screen.getByLabelText('Назва товару'), 'Новий колір');
  await user.click(screen.getByRole('button', { name: 'Скасувати' }));
  await user.click(screen.getByRole('button', { name: 'Вийти й зберегти чернетку' }));
  await user.click(screen.getByRole('button', { name: 'Додати колір' }));
  expect(screen.getByRole('heading', { name: 'Новий колір', level: 1 })).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Скасувати' }));
  await user.click(screen.getByRole('button', { name: 'Видалити чернетку' }));
  await user.click(screen.getByRole('button', { name: 'Додати колір' }));
  expect(screen.getByRole('heading', { name: 'Додати товар', level: 1 })).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Скасувати' }));

  await user.click(screen.getByRole('button', { name: 'До каталогу' }));
  await user.click(screen.getByRole('button', { name: 'Додати товар' }));
  expect(screen.getByRole('heading', { name: 'ZIP 2', level: 1 })).toBeTruthy();
  expect(screen.getByText('Чернетку відновлено з цього браузера.')).toBeTruthy();
  expect(screen.getByRole('img', { name: 'Обкладинка товару' }).getAttribute('src')).toBe(uploadedCover);
  expect(fetch.mock.calls.some(([url, init]) => url === '/api/admin/catalog' && init?.method === 'POST')).toBe(false);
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

  latest = {
    ...original,
    active: false,
    image: '/images/new-cover.webp',
    images: ['/images/new-cover.webp', '/images/new-photo.webp'],
  };
  rerender(page(1));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  await user.click(screen.getByRole('button', { name: 'Зберегти товар' }));
  await screen.findByText('Колір «Білий» збережено.');
  const patch = fetch.mock.calls.find(([path, init]) => path === '/api/admin/catalog/vf-tee-02' && init?.method === 'PATCH');
  const body = JSON.parse(String(patch?.[1]?.body));
  expect(body).toMatchObject({
    price: 1000, active: false, image: latest.image, images: latest.images,
  });
  expect(body).not.toHaveProperty('initialStock');
});
