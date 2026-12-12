// @vitest-environment jsdom

import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { AdminRevisions, initialAdminRevisions } from '../../shared/api/adminRevisions';
import type { OrderSaveOutcome } from './OrderDetailPanel';
import type { AdminOrderSummary } from './orderModels';
import { OrdersPage } from './OrdersPage';

vi.mock('./OrderDetailPanel', () => ({
  OrderDetailPanel: ({ order, onBack, onBusyChange, onSaveOutcome }: {
    order: AdminOrderSummary;
    onBack: () => void;
    onBusyChange: (busy: boolean) => void;
    onSaveOutcome: (outcome: OrderSaveOutcome) => void;
  }) => (
    <>
      <p>{order.customerName}</p>
      <input aria-label="Чернетка" />
      <button type="button" onClick={onBack}>До замовлень</button>
      <button type="button" onClick={() => onBusyChange(true)}>Почати запис</button>
      <button type="button" onClick={() => onBusyChange(false)}>Завершити запис</button>
      <button type="button" onClick={() => onSaveOutcome('saved')}>Запис підтверджено</button>
      <button type="button" onClick={() => onSaveOutcome('unconfirmed')}>Запис не підтверджено</button>
    </>
  ),
}));

const first: AdminOrderSummary = {
  id: 'first',
  number: 'VF-101',
  customerName: 'Покупець 101',
  createdAt: '2026-08-16T22:00:00Z',
  total: 300,
  currency: 'UAH',
  fulfillmentStatus: 'new',
  paymentStatus: 'none',
  paymentTestMode: false,
  trackingNumber: null,
};
const second: AdminOrderSummary = {
  ...first,
  id: 'second',
  number: 'VF-102',
  customerName: 'Покупець 102',
  fulfillmentStatus: 'ready',
  paymentStatus: 'paid',
  trackingNumber: 'SYN-102',
};
const third: AdminOrderSummary = { ...first, id: 'third', number: 'VF-103' };

function renderOrders({ narrow = false } = {}) {
  let items = [first, second, third];
  vi.stubGlobal('matchMedia', () => ({
    matches: narrow,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.stubGlobal('fetch', async () => Response.json({ items, total: items.length, page: 1, pageSize: 20 }));

  const page = (revision: number) => (
    <AdminRevisions.Provider value={{ ...initialAdminRevisions, 'orders.changed': revision }}>
      <OrdersPage />
    </AdminRevisions.Provider>
  );
  const { rerender } = render(page(0));
  return (next: AdminOrderSummary[]) => {
    items = next;
    rerender(page(1));
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('opens the first order on desktop and keeps the selected ID and draft when the queue is refreshed', async () => {
  const refresh = renderOrders();
  const user = userEvent.setup();
  await screen.findByRole('region', { name: 'Замовлення VF-101' });
  expect(screen.getByRole('button', { name: /VF-101/u }).getAttribute('aria-current')).toBe('true');
  const selectedCard = screen.getByRole('button', { name: /VF-102.*Покупець 102.*ТТН SYN-102.*Оплачено/u });
  expect(selectedCard.querySelector('time')?.dateTime).toBe(second.createdAt);
  selectedCard.focus();
  await user.keyboard('{Enter}');
  const selectedPanel = screen.getByRole('region', { name: 'Замовлення VF-102' });
  expect(document.activeElement).toBe(selectedPanel);
  const panel = within(selectedPanel);
  const draft = panel.getByRole<HTMLInputElement>('textbox', { name: 'Чернетка' });
  await user.type(draft, 'Збережена чернетка');
  selectedPanel.scrollTop = 90;

  refresh([third, first, { ...second, customerName: 'Покупець після оновлення' }]);
  await panel.findByText('Покупець після оновлення');
  expect(screen.getByRole('button', { name: /VF-102/u })).toBe(selectedCard);
  expect(selectedCard.getAttribute('aria-current')).toBe('true');
  expect(panel.getByRole('textbox', { name: 'Чернетка' })).toBe(draft);
  expect(draft.value).toBe('Збережена чернетка');
  expect(selectedPanel.scrollTop).toBe(90);
  expect(document.activeElement).toBe(draft);
});

it('blocks manual switching and keeps the selected panel until a write finishes after queue removal', async () => {
  const refresh = renderOrders();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /VF-102/u }));
  const panel = screen.getByRole('region', { name: 'Замовлення VF-102' });
  panel.scrollTop = 90;
  await user.click(within(panel).getByRole('button', { name: 'Почати запис' }));
  const anotherCard = screen.getByRole('button', { name: /VF-101/u });
  expect(anotherCard.getAttribute('aria-disabled')).toBe('true');
  await user.click(anotherCard);
  expect(screen.getByRole('region', { name: 'Замовлення VF-102' })).toBe(panel);

  refresh([first]);
  await screen.findByText('Знайдено: 1');
  expect(screen.queryByRole('button', { name: /VF-102/u })).toBeNull();
  expect(screen.getByRole('region', { name: 'Замовлення VF-102' })).toBe(panel);
  await user.click(within(panel).getByRole('button', { name: 'Завершити запис' }));
  expect(screen.queryByRole('region', { name: 'Замовлення VF-102' })).toBeNull();
  const replacement = screen.getByRole('region', { name: 'Замовлення VF-101' });
  expect(replacement.scrollTop).toBe(0);
  expect(document.activeElement).toBe(replacement);
});

it('opens mobile details explicitly and returns focus to the card or the queue heading', async () => {
  const refresh = renderOrders({ narrow: true });
  const user = userEvent.setup();
  const trigger = await screen.findByRole('button', { name: /VF-102/u });
  expect(screen.queryByLabelText('Чернетка')).toBeNull();

  await user.click(trigger);
  const panel = screen.getByRole('region', { name: 'Замовлення VF-102' });
  expect(document.activeElement).toBe(panel);
  expect(screen.queryByRole('list', { name: 'Список замовлень' })).toBeNull();
  await user.click(within(panel).getByRole('button', { name: 'До замовлень' }));
  expect(document.activeElement).toBe(trigger);

  await user.click(trigger);
  await user.click(screen.getByRole('button', { name: 'Почати запис' }));
  await user.click(screen.getByRole('button', { name: 'До замовлень' }));
  expect(screen.getByRole('region', { name: 'Замовлення VF-102' })).toBeDefined();
  refresh([first]);
  await screen.findByText('Знайдено: 1');
  await user.click(screen.getByRole('button', { name: 'Завершити запис' }));
  expect(screen.queryByLabelText('Чернетка')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Замовлення' }));
});

it.each([
  ['Запис підтверджено', 'status', 'Зміни збережено в замовленні VF-102.'],
  ['Запис не підтверджено', 'alert', 'Результат збереження замовлення VF-102 не підтверджено.'],
])('keeps %s feedback after the order leaves the current filter', async (action, role, message) => {
  const refresh = renderOrders();
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /VF-102/u }));
  const panel = within(screen.getByRole('region', { name: 'Замовлення VF-102' }));
  await user.click(panel.getByRole('button', { name: 'Почати запис' }));
  refresh([first]);
  await screen.findByText('Знайдено: 1');

  await user.click(panel.getByRole('button', { name: action }));
  await user.click(panel.getByRole('button', { name: 'Завершити запис' }));
  expect(screen.queryByRole('region', { name: 'Замовлення VF-102' })).toBeNull();
  expect(screen.getByText(message).getAttribute('role')).toBe(role);
});
