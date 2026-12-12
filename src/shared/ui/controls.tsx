import { useId, useState, type ComponentPropsWithRef, type ComponentPropsWithoutRef, type FormEvent, type ReactNode } from 'react';
import './controls.css';

type IconName = 'check' | 'close' | 'chevron' | 'plus' | 'minus' | 'unavailable' | 'warning' | 'search' | 'info' | 'upload' | 'trash';

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return <span className={`vf-icon vf-icon-${name}${className ? ` ${className}` : ''}`} aria-hidden="true" />;
}

type ButtonProps = ComponentPropsWithRef<'button'> & {
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger';
  icon?: IconName;
};

export function Button({ variant = 'secondary', icon, children, className, type = 'button', ...props }: ButtonProps) {
  return (
    <button {...props} type={type} className={`vf-button vf-button-${variant}${className ? ` ${className}` : ''}`}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

type InputProps = ComponentPropsWithRef<'input'> & { onClear?: () => void };

function useConstraintFeedback() {
  const id = useId();
  const [message, setMessage] = useState('');

  function onInvalid(event: FormEvent<HTMLInputElement | HTMLTextAreaElement>) {
    event.preventDefault();
    const field = event.currentTarget;
    const { validity } = field;
    const explanation = validity.valueMissing ? 'Заповніть це поле.'
      : validity.patternMismatch && field.title ? field.title
        : validity.rangeUnderflow ? `Мінімальне значення — ${field.getAttribute('min')}.`
          : validity.rangeOverflow ? `Максимальне значення — ${field.getAttribute('max')}.`
            : 'Перевірте формат значення.';
    setMessage(explanation);
    if (field.form?.querySelector('input:invalid, textarea:invalid') === field) field.focus();
  }

  return { id, message, onInvalid, clear: () => setMessage('') };
}

export function Input({ type = 'text', value, onClear, className, onChange, ...props }: InputProps) {
  const feedback = useConstraintFeedback();
  return (
    <>
      <span className={`vf-input-control${className ? ` ${className}` : ''}`}>
        {type === 'search' && <Icon name="search" className="vf-input-prefix" />}
        <input {...props} type={type} value={value} aria-invalid={!!feedback.message || props['aria-invalid']}
          aria-describedby={[props['aria-describedby'], feedback.message && feedback.id].filter(Boolean).join(' ') || undefined}
          onInvalid={feedback.onInvalid}
          onChange={(event) => { feedback.clear(); onChange?.(event); }} />
        {onClear && value && (
          <Button className="vf-input-clear" variant="quiet" icon="close"
            aria-label="Очистити поле" onClick={(event) => {
              event.currentTarget.parentElement?.querySelector('input')?.focus();
              feedback.clear();
              onClear();
            }} />
        )}
        <Icon name="warning" className="vf-input-error" />
        <Icon name="unavailable" className="vf-input-disabled" />
      </span>
      {feedback.message && <span id={feedback.id} className="vf-control-error" role="alert">{feedback.message}</span>}
    </>
  );
}

type NumberInputProps = Omit<ComponentPropsWithRef<'input'>, 'type' | 'value' | 'onChange' | 'min' | 'max' | 'step'> & {
  value: string | number;
  min?: number;
  max?: number;
  step?: number | 'any';
  onValueChange: (value: string) => void;
};

export function NumberInput({
  value, min, max, step = 1, onValueChange, disabled, readOnly, className, ...props
}: NumberInputProps) {
  const feedback = useConstraintFeedback();
  const current = value === '' ? undefined : Number(value);
  const increment = step === 'any' ? 1 : step;

  function change(direction: 1 | -1) {
    const next = current === undefined
      ? (min ?? 0) + (direction === 1 ? increment : 0)
      : Number((current + direction * increment).toPrecision(15));
    feedback.clear();
    onValueChange(String(Math.max(min ?? -Infinity, Math.min(next, max ?? Infinity))));
  }

  return (
    <>
      <span className={`vf-number-control${className ? ` ${className}` : ''}`}>
        <Button variant="quiet" icon="minus" aria-label="Зменшити значення"
          disabled={disabled || readOnly || (min !== undefined && (current ?? min) <= min)}
          onClick={() => change(-1)} />
        <input {...props} type="number" value={value} min={min} max={max} step={step}
          disabled={disabled} readOnly={readOnly} aria-invalid={!!feedback.message || props['aria-invalid']}
          aria-describedby={[props['aria-describedby'], feedback.message && feedback.id].filter(Boolean).join(' ') || undefined}
          onInvalid={feedback.onInvalid}
          onChange={(event) => { feedback.clear(); onValueChange(event.target.value); }} />
        <Button variant="quiet" icon="plus" aria-label="Збільшити значення"
          disabled={disabled || readOnly || (max !== undefined && (current ?? min ?? 0) >= max)}
          onClick={() => change(1)} />
      </span>
      {feedback.message && <span id={feedback.id} className="vf-control-error" role="alert">{feedback.message}</span>}
    </>
  );
}

export function Textarea({ className, onChange, ...props }: ComponentPropsWithoutRef<'textarea'>) {
  const feedback = useConstraintFeedback();
  return (
    <>
      <textarea {...props} className={`vf-textarea${className ? ` ${className}` : ''}`}
        aria-invalid={!!feedback.message || props['aria-invalid']}
        aria-describedby={[props['aria-describedby'], feedback.message && feedback.id].filter(Boolean).join(' ') || undefined}
        onInvalid={feedback.onInvalid} onChange={(event) => { feedback.clear(); onChange?.(event); }} />
      {feedback.message && <span id={feedback.id} className="vf-control-error" role="alert">{feedback.message}</span>}
    </>
  );
}

type ChoiceProps = Omit<ComponentPropsWithoutRef<'input'>, 'type' | 'children' | 'className'> & {
  kind?: 'check' | 'radio' | 'switch';
  children: ReactNode;
};

export function Choice({ kind = 'check', children, ...props }: ChoiceProps) {
  return (
    <label className={`vf-choice vf-choice-${kind}`}>
      <input {...props} type={kind === 'radio' ? 'radio' : 'checkbox'}
        role={kind === 'switch' ? 'switch' : undefined} />
      <span>{children}</span>
      {kind === 'check' && (
        <span className="vf-choice-mark" aria-hidden="true">
          <Icon name="plus" /><Icon name="check" />
        </span>
      )}
    </label>
  );
}
