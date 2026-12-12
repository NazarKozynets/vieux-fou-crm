import { OrderDetailContent } from './OrderDetailPanel';
import type { AdminOrderSummary } from './orderModels';

export function OrderDetailDialog({ order, onDismiss, onRefresh }: {
  order: AdminOrderSummary;
  onDismiss: () => void;
  onRefresh: () => void;
}) {
  return <OrderDetailContent modal order={order} onBack={onDismiss} onRefresh={onRefresh} />;
}
