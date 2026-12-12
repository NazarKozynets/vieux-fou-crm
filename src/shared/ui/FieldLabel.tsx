import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './controls';

export function FieldHelp({ name, text }: { name: string; text: string }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const closeTimer = useRef<number>(undefined);
  const [open, setOpen] = useState(false);
  const canUsePopover = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype;

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  useLayoutEffect(() => {
    const button = trigger.current;
    const bubble = tip.current;
    if (!open || !button || !bubble) return;

    const position = () => {
      const bounds = button.getBoundingClientRect();
      const margin = 8;
      const height = bubble.offsetHeight;
      const viewport = document.documentElement;
      const below = viewport.clientHeight - bounds.bottom - margin;
      const above = bounds.top - margin;
      const top = below < height && above > below ? above - height : bounds.bottom + margin;
      const left = bounds.left + (bounds.width - bubble.offsetWidth) / 2;
      bubble.style.top = `${Math.max(margin, top)}px`;
      bubble.style.left = `${Math.max(margin, Math.min(left, viewport.clientWidth - bubble.offsetWidth - margin))}px`;
    };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !button.contains(event.target) && !bubble.contains(event.target)) {
        setOpen(false);
      }
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    };

    if (canUsePopover) bubble.showPopover();
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', onEscape, true);
    return () => {
      if (canUsePopover) bubble.hidePopover();
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', onEscape, true);
    };
  }, [canUsePopover, open, text]);

  function show() {
    window.clearTimeout(closeTimer.current);
    setOpen(true);
  }

  function deferClose() {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => {
      if (document.activeElement !== trigger.current) setOpen(false);
    }, 130);
  }

  return (
    <>
      <button ref={trigger} className="vf-field-help" type="button"
        aria-label={`Підказка для поля «${name}»`} aria-describedby={id}
        onPointerEnter={show} onPointerLeave={deferClose} onFocus={show} onBlur={deferClose} onClick={show}>
        <Icon name="info" />
      </button>
      <span ref={tip} role="tooltip" id={id} className="vf-field-tooltip" hidden={!open}
        popover={canUsePopover ? 'manual' : undefined} onPointerEnter={show} onPointerLeave={deferClose}>
        {text}
      </span>
    </>
  );
}

export function FieldLabel({ htmlFor, help, children }: { htmlFor?: string; help: string; children: ReactNode }) {
  return (
    <div className="vf-field-label">
      {htmlFor ? <label htmlFor={htmlFor}>{children}</label> : <span>{children}</span>}
      <FieldHelp name={typeof children === 'string' ? children : 'введення'} text={help} />
    </div>
  );
}
