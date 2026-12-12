import { Button } from '../shared/ui/controls';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdminApiError,
  adminFetch,
  onAdminUnauthorized,
} from '../shared/api/admin';
import { LoginForm } from './LoginForm';
import { type WorkspacePages, Workspace } from './Workspace';
import { useAdminRealtime } from './useAdminRealtime';
import { AdminRevisions } from '../shared/api/adminRevisions';

type SessionState =
  'checking' | 'check-error' | 'signed-out' | 'restored' | 'signed-in';

export function App({ pages }: { pages: WorkspacePages }) {
  const [session, setSession] = useState<SessionState>('checking');
  const [checkAttempt, setCheckAttempt] = useState(0);
  const [expired, setExpired] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutFailed, setLogoutFailed] = useState(false);
  const logoutRequest = useRef<AbortController | null>(null);
  const authenticated = session === 'restored' || session === 'signed-in';

  const expireSession = useCallback(() => {
    logoutRequest.current?.abort();
    logoutRequest.current = null;
    setLoggingOut(false);
    setLogoutFailed(false);
    setExpired(true);
    setSession('signed-out');
  }, []);
  const revisions = useAdminRealtime(authenticated && !loggingOut, expireSession);

  useEffect(() => {
    const controller = new AbortController();

    void (async () => {
      try {
        const result = await adminFetch<{ authenticated: true }>(
          '/auth/session',
          {
            signal: controller.signal,
          },
        );
        if (!controller.signal.aborted) {
          setSession(
            result?.authenticated === true ? 'restored' : 'check-error',
          );
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setSession(
            error instanceof AdminApiError && error.status === 401
              ? 'signed-out'
              : 'check-error',
          );
        }
      }
    })();

    return () => controller.abort();
  }, [checkAttempt]);

  useEffect(() => {
    const unsubscribe = onAdminUnauthorized(expireSession);

    return () => {
      unsubscribe();
      logoutRequest.current?.abort();
      logoutRequest.current = null;
    };
  }, [expireSession]);

  async function logout() {
    if (logoutRequest.current) {
      return;
    }

    const controller = new AbortController();
    logoutRequest.current = controller;
    setLoggingOut(true);
    setLogoutFailed(false);

    try {
      await adminFetch<void>('/auth/session', {
        method: 'DELETE',
        signal: controller.signal,
      });
      if (!controller.signal.aborted) {
        setSession('signed-out');
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error instanceof AdminApiError && error.status === 401) {
          setSession('signed-out');
        } else {
          setLogoutFailed(true);
        }
      }
    } finally {
      if (!controller.signal.aborted) {
        logoutRequest.current = null;
        setLoggingOut(false);
      }
    }
  }

  if (authenticated) {
    return (
      <AdminRevisions.Provider value={revisions}>
        <Workspace
          pages={pages}
          focusOnEntry={session === 'signed-in'}
          loggingOut={loggingOut}
          logoutFailed={logoutFailed}
          onLogout={logout}
        />
      </AdminRevisions.Provider>
    );
  }

  return (
    <main className="vf-auth">
      <div className="vf-auth-panel">
        <span className="vf-app-wordmark" role="img" aria-label="Vieux Fou" />
        {session === 'signed-out' ? (
          <LoginForm
            expired={expired}
            onSuccess={() => {
              setExpired(false);
              setSession('signed-in');
            }}
          />
        ) : (
          <>
            <h1>Вхід до CRM</h1>
            {session === 'checking' ? (
              <p role="status">Перевіряємо сеанс…</p>
            ) : (
              <>
                <p role="alert">Не вдалося перевірити сеанс.</p>
                <Button
                  className="vf-auth-button"
                  variant="primary"
                  type="button"
                  onClick={() => {
                    setSession('checking');
                    setCheckAttempt((attempt) => attempt + 1);
                  }}
                >
                  Повторити
                </Button>
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}
