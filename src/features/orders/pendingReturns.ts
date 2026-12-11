import { createContext } from 'react';
import type { ReceiveReturn } from './orderModels';

export const PendingOrderReturns = createContext<Map<string, ReceiveReturn> | null>(null);
