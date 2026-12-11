export const fulfillmentLabels = {
  new: 'Нове',
  processing: 'В обробці',
  ready: 'До відправлення',
  shipped: 'Відправлено',
  delivered: 'Доставлено',
  cancelled: 'Скасовано',
  returned: 'Повернено',
};

export type FulfillmentStatus = keyof typeof fulfillmentLabels;
export type PaymentFilter = '' | 'paid' | 'unpaid';

export const paymentLabels = {
  creating: 'Створюється',
  pending: 'Очікує оплати',
  paid: 'Оплачено',
  failed: 'Помилка оплати',
  expired: 'Строк оплати минув',
  reversed: 'Платіж повернено',
  reconciliation_required: 'Потрібна звірка',
  cod_due: 'До сплати',
  none: 'Не оплачено',
};

type PaymentStatus = keyof typeof paymentLabels;
type PaymentMethod = 'monobank' | 'liqpay' | 'cod';

interface Customer {
  name: string;
  email: string;
  phone: string;
  city: string;
  address: string;
}

interface DeliverySnapshot {
  country: 'UA';
  carrier: 'nova_poshta' | 'ukrposhta';
  cityId: string;
  branchId: string;
  cityName: string;
  branchName: string;
  address: string;
  postcode?: string;
}

interface OrderLine {
  productId: string;
  name: string;
  size: 'XS' | 'S' | 'M' | 'L' | 'XL';
  quantity: number;
  unitPrice: number;
}

interface OrderReceipt {
  id: string;
  number: string;
  subtotal: number;
  shipping: number;
  total: number;
  currency: 'UAH';
  status: 'demo' | 'placed';
  paymentMethod?: PaymentMethod;
  delivery?: DeliverySnapshot;
  items: OrderLine[];
  createdAt: string;
}

export interface AdminOrderSummary {
  id: string;
  number: string;
  customerName: string;
  createdAt: string;
  total: number;
  currency: 'UAH';
  fulfillmentStatus: FulfillmentStatus;
  paymentStatus: PaymentStatus;
  paymentTestMode: boolean;
  trackingNumber: string | null;
}

export interface AdminOrderDetail extends AdminOrderSummary {
  receipt: OrderReceipt;
  customer: Customer;
  returns?: OrderReturn[];
}

interface OrderReturn extends Pick<OrderLine, 'productId' | 'size'> {
  received: number;
  sellable: number;
}

export interface ReceiveReturn {
  requestId: string;
  items: Array<Pick<OrderLine, 'productId' | 'size' | 'quantity'> & { sellable: boolean }>;
}

export interface AdminOrderPage {
  items: AdminOrderSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface OrderUpdate {
  status?: FulfillmentStatus;
  trackingNumber?: string | null;
}

const uah = new Intl.NumberFormat('uk-UA', {
  style: 'currency',
  currency: 'UAH',
  currencyDisplay: 'narrowSymbol',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export const formatMoney = (total: number) => uah.format(total);
