// @vitest-environment jsdom

import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { AdminRevisions, initialAdminRevisions } from '../../shared/api/adminRevisions';
import { OrderDetailDialog } from './OrderDetailDialog';
import type { AdminOrderDetail, ReceiveReturn } from './orderModels';
import { PendingOrderReturns } from './pendingReturns';

const createdAt = '2026-01-10T13:00:00Z';
const original: AdminOrderDetail = {
  id: 'synthetic-order', number: 'VF-TEST', customerName: 'Покупець', createdAt,
  total: 300, currency: 'UAH', fulfillmentStatus: 'shipped', paymentStatus: 'cod_due',
  paymentTestMode: false, trackingNumber: 'SYN-10',
  receipt: {
    id: 'synthetic-order', number: 'VF-TEST', createdAt, subtotal: 300, total: 300, shipping: 0,
    currency: 'UAH', status: 'placed', paymentMethod: 'cod', items: [
      { productId: 'white-tee', name: 'Футболка біла', size: 'M', quantity: 2, unitPrice: 100 },
      { productId: 'black-tee', name: 'Футболка чорна', size: 'M', quantity: 1, unitPrice: 100 },
    ],
  },
  customer: { name: 'Покупець', email: 'synthetic@example.test', phone: '000', city: 'Львів', address: 'Відділення' },
};

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  vi.unstubAllGlobals();
});

it('keeps live drafts and replays a response lost after commit even after reopening the order', async () => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) { this.open = true; },
  });
  let persisted = original;
  const writes: ReceiveReturn[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/admin/catalog') {
      return Response.json({ items: [{ id: 'white-tee', color: 'Білий' }, { id: 'black-tee', color: 'Чорний' }] });
    }
    if (url.endsWith('/returns') && init?.method === 'POST') {
      writes.push(JSON.parse(String(init.body)));
      if (writes.length === 1) {
        persisted = { ...persisted, returns: [{ productId: 'white-tee', size: 'M', received: 2, sellable: 1 }] };
        throw new TypeError('Synthetic response was lost after the commit');
      }
    }
    return Response.json(persisted);
  }));

  const user = userEvent.setup();
  const pending = new Map<string, ReceiveReturn>();
  const dialog = (revision: number, open = true) => (
    <AdminRevisions.Provider value={{ ...initialAdminRevisions, 'orders.changed': revision }}>
      <PendingOrderReturns.Provider value={pending}>
        {open && <OrderDetailDialog order={original} onDismiss={() => {}} onRefresh={() => {}} />}
      </PendingOrderReturns.Provider>
    </AdminRevisions.Provider>
  );
  const { rerender } = render(dialog(0));
  const white = within(await screen.findByRole('group', { name: 'Футболка біла · M' }));
  await white.findByText('Білий · white-tee');
  const good = white.getByLabelText<HTMLInputElement>('Придатні');
  const bad = white.getByLabelText<HTMLInputElement>('Непридатні');
  await user.type(good, '1');
  await user.type(bad, '1');
  const tracking = screen.getByLabelText<HTMLInputElement>('Номер ТТН');
  await user.clear(tracking);
  await user.type(tracking, 'SYN-MY-DRAFT');

  persisted = { ...persisted, trackingNumber: 'SYN-NEW' };
  rerender(dialog(1));
  await screen.findByText('SYN-NEW');
  expect(tracking.value).toBe('SYN-MY-DRAFT');
  expect(good.value).toBe('1');
  expect(bad.value).toBe('1');

  await user.click(screen.getByRole('button', { name: 'Підтвердити приймання' }));
  await white.findByText('Прийнято 2, з них придатних 1. Ще можна прийняти 0.');
  await screen.findByText('Результат приймання не підтверджено. Повторіть той самий запит.');
  expect(tracking.value).toBe('SYN-MY-DRAFT');
  rerender(dialog(1, false));
  rerender(dialog(1));

  const restored = within(await screen.findByRole('group', { name: 'Футболка біла · M' }));
  expect(restored.getByLabelText<HTMLInputElement>('Придатні').value).toBe('1');
  expect(restored.getByLabelText<HTMLInputElement>('Непридатні').value).toBe('1');
  await user.click(await screen.findByRole('button', { name: 'Повторити приймання' }));
  await screen.findByText('Повернення прийнято.');
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Приймання повернення' }));
  expect(writes[0]?.items).toEqual([
    { productId: 'white-tee', size: 'M', quantity: 1, sellable: true },
    { productId: 'white-tee', size: 'M', quantity: 1, sellable: false },
  ]);
  expect(writes[0]?.requestId).toMatch(/^[a-f0-9-]{36}$/u);
  expect(writes[1]).toEqual(writes[0]);
  expect(pending.size).toBe(0);
});
