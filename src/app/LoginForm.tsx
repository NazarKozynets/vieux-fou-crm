import { Button, Input } from '../shared/ui/controls';
import { FieldLabel } from '../shared/ui/FieldLabel';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { AdminApiError, adminFetch } from '../shared/api/admin';

export function LoginForm({
  expired,
  onSuccess,
}: {
  expired: boolean;
  onSuccess: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const request = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<
    'password' | 'rate-limit' | 'request' | null
  >(null);

  useEffect(() => {
    heading.current?.focus();
    return () => request.current?.abort();
  }, []);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current) {
      return;
    }

    const form = event.currentTarget;
    const password = new FormData(form).get('password');

    if (typeof password !== 'string' || password.length === 0) {
      return;
    }

    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError(null);

    try {
      const result = await adminFetch<{ authenticated: true }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ password }),
        signal: controller.signal,
      });

      if (!controller.signal.aborted) {
        if (result?.authenticated === true) {
          form.reset();
          onSuccess();
        } else {
          setError('request');
        }
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        if (failure instanceof AdminApiError && failure.status === 401) {
          setError('password');
        } else if (failure instanceof AdminApiError && failure.status === 429) {
          setError('rate-limit');
        } else {
          setError('request');
        }
      }
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setPending(false);
      }
    }
  }

  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        Вхід до CRM
      </h1>
      {expired && <p role="status">Сеанс завершився. Увійдіть ще раз.</p>}
      <form className="vf-auth-form" onSubmit={login}>
        <FieldLabel htmlFor="owner-password" help="Введіть пароль облікового запису власника CRM.">Пароль</FieldLabel>
        <Input
          id="owner-password"
          name="password"
          type="password"
          placeholder="Введіть пароль"
          autoComplete="current-password"
          required
          readOnly={pending}
          aria-invalid={error === 'password' || undefined}
          aria-describedby={error ? 'vf-login-error' : undefined}
          onChange={() => {
            if (error === 'password') setError(null);
          }}
        />
        {error && (
          <p className="vf-auth-error" id="vf-login-error" role="alert">
            {error === 'password' && 'Неправильний пароль.'}
            {error === 'rate-limit' && 'Забагато спроб. Спробуйте пізніше.'}
            {error === 'request' && 'Не вдалося увійти. Спробуйте ще раз.'}
          </p>
        )}
        <Button className="vf-auth-button" type="submit" variant="primary" disabled={pending}>
          {pending ? 'Входимо…' : 'Увійти'}
        </Button>
      </form>
    </>
  );
}
