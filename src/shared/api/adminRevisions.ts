import { createContext, useContext } from 'react';

export const adminEvents = ['catalog.changed', 'orders.changed', 'notifications.changed'] as const;
export type AdminEvent = (typeof adminEvents)[number];

export const initialAdminRevisions: Record<AdminEvent, number> = {
  'catalog.changed': 0,
  'orders.changed': 0,
  'notifications.changed': 0,
};

export const AdminRevisions = createContext(initialAdminRevisions);

export function useAdminRevision(event: AdminEvent) {
  return useContext(AdminRevisions)[event];
}
