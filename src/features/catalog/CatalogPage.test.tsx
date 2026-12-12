// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { AdminRevisions, initialAdminRevisions } from '../../shared/api/adminRevisions';
import { CatalogPage } from './CatalogPage';
import type { CatalogSnapshot } from './catalog';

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

it('saves stock from the color editor without submitting its unsaved fields', async () => {
  const inventory = { size: 'M', physical: 1, reserved: 0, available: 1, version: 0 };
  const writes: [string, unknown][] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      writes.push([url, JSON.parse(String(init.body))]);
    }
    if (url === '/api/admin/catalog') return Response.json(catalog);
    if (url === '/api/admin/inventory/vf-tee-02') {
      return Response.json({ items: [inventory] });
    }
    if (url === '/api/admin/inventory/vf-tee-02/M') {
      return Response.json({ ...inventory, physical: 2, available: 2, version: 1 });
    }
    return new Response(null, { status: 404 });
  }));
  const user = userEvent.setup();
  render(<CatalogPage />);
  await user.click(await screen.findByRole('button', { name: 'Спільна модель' }));
  await user.click(screen.getByRole('button', { name: 'Редагувати колір Білий' }));
  const name = screen.getByLabelText<HTMLInputElement>('Назва');
  await user.clear(name);
  await user.type(name, 'Чернетка назви');

  const summary = screen.getByText('Залишки за розмірами');
  await user.click(summary);
  const amount = await screen.findByLabelText<HTMLInputElement>('Фізична кількість, M');
  await user.clear(amount);
  await user.type(amount, '2');
  await user.click(screen.getByRole('button', { name: 'Зберегти залишок, M' }));
  await screen.findByText('Залишок M збережено.');
  await user.click(summary);

  expect(name.value).toBe('Чернетка назви');
  expect(writes).toEqual([['/api/admin/inventory/vf-tee-02/M', { physical: 2, expectedVersion: 0 }]]);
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
  const patch = fetch.mock.calls.find(([path]) => path === '/api/admin/catalog/vf-tee-02');
  expect(JSON.parse(String(patch?.[1]?.body))).toMatchObject({
    price: 1000, active: false, images: ['/images/new-photo.webp'],
  });
});
