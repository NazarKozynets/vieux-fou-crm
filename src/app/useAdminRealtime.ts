import { useEffect, useState } from 'react';
import { AdminApiError, adminFetch } from '../shared/api/admin';
import { adminEvents, initialAdminRevisions } from '../shared/api/adminRevisions';

const maxRetryMs = 30_000;

export function useAdminRealtime(active: boolean, onSessionExpired: () => void) {
  const [revisions, setRevisions] = useState(initialAdminRevisions);

  useEffect(() => {
    if (!active || typeof WebSocket === 'undefined') return;

    const lifetime = new AbortController();
    const endpoint = new URL('/api/admin/realtime', window.location.origin);
    endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:';
    let socket: WebSocket | undefined;
    let retryMs = 1000;
    let timer: number;

    function retry() {
      timer = window.setTimeout(connect, retryMs);
      retryMs = Math.min(retryMs * 2, maxRetryMs);
    }

    function connect() {
      try {
        socket = new WebSocket(endpoint);
      } catch {
        retry();
        return;
      }

      const connection = socket;
      const isCurrent = () => !lifetime.signal.aborted && connection === socket;
      connection.onopen = () => {
        if (!isCurrent()) return;
        retryMs = 1000;
        setRevisions((value) => ({
          'catalog.changed': value['catalog.changed'] + 1,
          'orders.changed': value['orders.changed'] + 1,
          'notifications.changed': value['notifications.changed'] + 1,
        }));
      };
      connection.onmessage = ({ data }) => {
        if (!isCurrent() || typeof data !== 'string') return;
        try {
          const message: { type?: unknown } | null = JSON.parse(data);
          const event = adminEvents.find((type) => type === message?.type);
          if (event) setRevisions((value) => ({ ...value, [event]: value[event] + 1 }));
        } catch {
          // Invalid messages do not invalidate an HTTP snapshot.
        }
      };
      connection.onclose = () => {
        if (!isCurrent()) return;
        socket = undefined;
        retry();
        // The browser does not expose a failed upgrade's HTTP status.
        void adminFetch('/auth/session', { signal: lifetime.signal }).catch((error: unknown) => {
          if (!lifetime.signal.aborted && error instanceof AdminApiError && error.status === 401) {
            onSessionExpired();
          }
        });
      };
    }

    timer = window.setTimeout(connect, 0);
    return () => {
      lifetime.abort();
      window.clearTimeout(timer);
      socket?.close();
    };
  }, [active, onSessionExpired]);

  return revisions;
}
