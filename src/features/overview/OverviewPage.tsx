import { Button } from '../../shared/ui/controls';
import { useEffect, useState } from 'react';
import { adminFetch } from '../../shared/api/admin';
import './overview.css';

interface OverviewMetrics {
  orderCount: number;
  paidOrderCount: number;
  paidTotal: number;
  toShipCount: number;
  currency: 'UAH';
}

type OverviewResult = { attempt: number } & (
  { type: 'success'; metrics: OverviewMetrics } | { type: 'error' }
);

const counts = new Intl.NumberFormat('uk-UA');

export function OverviewPage() {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<OverviewResult>();

  useEffect(() => {
    const request = new AbortController();

    void adminFetch<OverviewMetrics>('/overview', {
      signal: request.signal,
    }).then(
      (metrics) => {
        if (!request.signal.aborted)
          setResult({ attempt, type: 'success', metrics });
      },
      () => {
        if (!request.signal.aborted) setResult({ attempt, type: 'error' });
      },
    );

    return () => request.abort();
  }, [attempt]);

  const current = result?.attempt === attempt ? result : undefined;

  return (
    <section className="vf-overview-page" aria-labelledby="vf-overview-title">
      <h1 id="vf-overview-title">Огляд</h1>
      <p className="vf-overview-period">За весь час</p>

      {!current && <p role="status">Завантажуємо показники…</p>}

      {current?.type === 'error' && (
        <div className="vf-overview-feedback">
          <p role="alert">Не вдалося завантажити показники.</p>
          <Button
            type="button"
            onClick={() => setAttempt((previous) => previous + 1)}
          >
            Спробувати ще раз
          </Button>
        </div>
      )}

      {current?.type === 'success' && <Metrics metrics={current.metrics} />}
    </section>
  );
}

function Metrics({ metrics }: { metrics: OverviewMetrics }) {
  const money = new Intl.NumberFormat('uk-UA', {
    style: 'currency',
    currency: metrics.currency,
    currencyDisplay: 'narrowSymbol',
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  });
  const values = [
    ['Реальні замовлення', counts.format(metrics.orderCount)],
    ['Оплачені замовлення', counts.format(metrics.paidOrderCount)],
    ['Сума підтверджених оплат', money.format(metrics.paidTotal)],
    ['До відправлення', counts.format(metrics.toShipCount)],
  ];

  return (
    <>
      {metrics.orderCount === 0 && <p role="status">Реальних замовлень поки немає.</p>}
      <dl className="vf-overview-metrics">
        {values.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
