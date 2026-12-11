import { paymentLabels, type AdminOrderSummary } from './orderModels';

export function PaymentBadge({
  paymentStatus,
  paymentTestMode,
}: Pick<AdminOrderSummary, 'paymentStatus' | 'paymentTestMode'>) {
  const confirmed = paymentStatus === 'paid' && !paymentTestMode;
  const label =
    paymentTestMode && paymentStatus === 'paid'
      ? 'Тест підтверджено'
      : (paymentLabels[paymentStatus] ?? 'Невідомий статус');

  return (
    <span className="vf-orders-payment">
      <span className="vf-orders-badge" data-confirmed={confirmed}>
        {label}
      </span>
      {paymentTestMode && <span className="vf-orders-test-mode">Тестовий режим</span>}
    </span>
  );
}
