import { Button, Input } from '../../shared/ui/controls';
import { FieldLabel } from '../../shared/ui/FieldLabel';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { AdminApiError, adminFetch } from '../../shared/api/admin';
import { sizes, type CatalogModel, type SizeMeasurement } from './catalog';

export function ModelEditor({ model, onSaved }: {
  model: CatalogModel;
  onSaved: (saved: CatalogModel) => void;
}) {
  const pending = useRef<AbortController | null>(null);
  const nameId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<Record<string, string>>({});

  useEffect(() => () => pending.current?.abort(), []);

  function change(field: string, value: string) {
    setDraft((previous) => ({ ...previous, [field]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;

    const data = new FormData(event.currentTarget);
    const name = String(data.get('name') ?? '').trim();
    const measurements: SizeMeasurement[] = [];
    for (const size of sizes) {
      const width = data.get(`${size}-width`);
      const length = data.get(`${size}-length`);
      if (width === '' && length === '') continue;
      const widthCm = Number(width);
      const lengthCm = Number(length);
      if (!(widthCm > 0 && lengthCm > 0 && Number.isFinite(widthCm) && Number.isFinite(lengthCm))) {
        setError(`Для розміру ${size} вкажіть додатну ширину й довжину або залиште обидва поля порожніми.`);
        return;
      }
      measurements.push({ size, widthCm, lengthCm });
    }
    if (!name) {
      setError('Вкажіть назву моделі.');
      return;
    }

    const request = new AbortController();
    pending.current = request;
    setSaving(true);
    setError('');
    try {
      const saved = await adminFetch<CatalogModel>(`/catalog/models/${encodeURIComponent(model.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ name, measurements }),
        signal: request.signal,
      });
      if (!request.signal.aborted) {
        onSaved(saved);
        setDraft({});
      }
    } catch (problem) {
      if (!request.signal.aborted) {
        setError(problem instanceof AdminApiError && problem.status === 404
          ? 'Модель більше недоступна. Введені мірки залишилися у формі.'
          : 'Не вдалося зберегти модель. Перевірте назву й мірки та спробуйте ще раз.');
      }
    } finally {
      pending.current = null;
      if (!request.signal.aborted) setSaving(false);
    }
  }

  return (
    <form className="vf-catalog-editor vf-catalog-model-form" onSubmit={submit}>
      <fieldset disabled={saving}>
        <div className="vf-catalog-model-name">
          <FieldLabel htmlFor={nameId} help="Введіть спільну назву моделі для всіх її кольорів.">Назва моделі</FieldLabel>
          <Input id={nameId} name="name" placeholder="Футболка Le Fou" value={draft.name ?? model.name} maxLength={120} required
            onChange={(event) => change('name', event.target.value)} />
        </div>
        <h3>Спільні мірки</h3>
        <p>Застосовуються до всіх кольорів моделі. Для кожного розміру заповніть обидва значення або залиште їх порожніми.</p>
        <table className="vf-catalog-measurements" aria-label="Спільні мірки за розмірами">
          <thead>
            <tr>
              <th scope="col">Розмір</th>
              <th scope="col"><FieldLabel help="Введіть ширину виробу в сантиметрах.">Ширина, см</FieldLabel></th>
              <th scope="col"><FieldLabel help="Введіть довжину виробу в сантиметрах.">Довжина, см</FieldLabel></th>
            </tr>
          </thead>
          <tbody>
            {sizes.map((size) => {
              const measurement = model.measurements.find((item) => item.size === size);
              return (
                <tr key={size}>
                  <th scope="row">{size}</th>
                  <td><Input type="number" step="any" min={0} inputMode="decimal" name={`${size}-width`} placeholder="52"
                    aria-label={`Ширина, ${size}, см`} value={draft[`${size}-width`] ?? measurement?.widthCm ?? ''}
                    onChange={(event) => change(`${size}-width`, event.target.value)} /></td>
                  <td><Input type="number" step="any" min={0} inputMode="decimal" name={`${size}-length`} placeholder="70"
                    aria-label={`Довжина, ${size}, см`} value={draft[`${size}-length`] ?? measurement?.lengthCm ?? ''}
                    onChange={(event) => change(`${size}-length`, event.target.value)} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <Button type="submit" variant="primary" icon="check" disabled={saving || Object.keys(draft).length === 0}>
        {saving ? 'Зберігаємо…' : 'Зберегти модель'}
      </Button>
    </form>
  );
}
