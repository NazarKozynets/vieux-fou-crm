import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Icon } from './controls';
import { FieldHelp } from './FieldLabel';

interface Option<Value extends string> {
  value: Value;
  label: string;
}

interface SelectProps<Value extends string> {
  label: string;
  help?: string;
  value: Value | '';
  options: readonly Option<Value>[];
  onChange: (value: Value) => void;
  name?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  invalid?: boolean;
  className?: string;
  inputId?: string;
}

const canUsePopover = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype;

function placeMenu(button: HTMLButtonElement, menu: HTMLUListElement) {
  const box = button.getBoundingClientRect();
  const gap = 6;
  const viewport = document.documentElement.clientHeight;
  const below = viewport - box.bottom - gap * 2;
  const above = box.top - gap * 2;
  const placeAbove = below < 240 && above > below;
  const height = Math.max(1, Math.min(240, placeAbove ? above : below));

  menu.style.insetInlineStart = `${box.left}px`;
  menu.style.inlineSize = `${box.width}px`;
  menu.style.maxBlockSize = `${height}px`;
  menu.style.insetBlockStart = placeAbove ? 'auto' : `${box.bottom + gap}px`;
  menu.style.insetBlockEnd = placeAbove ? `${viewport - box.top + gap}px` : 'auto';
}

export function Select<Value extends string>({
  label, help, value, options, onChange, name, placeholder = 'Оберіть варіант', disabled, required,
  invalid, className, inputId,
}: SelectProps<Value>) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const search = useRef({ letters: '', at: 0 });
  const selected = options.findIndex((option) => option.value === value);
  const [active, setActive] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const open = expanded && !disabled && options.length > 0;
  const current = Math.min(active, options.length - 1);
  const optionId = (index: number) => `${id}-option-${index}`;

  useLayoutEffect(() => {
    if (!open || !trigger.current || !list.current) return;
    const button = trigger.current;
    const menu = list.current;
    function outside(event: PointerEvent) {
      if (!button.contains(event.target as Node) && !menu.contains(event.target as Node)) {
        setExpanded(false);
      }
    }
    if (canUsePopover) {
      menu.showPopover();
      placeMenu(button, menu);
    }
    const reposition = () => placeMenu(button, menu);
    if (canUsePopover) {
      window.addEventListener('resize', reposition);
      window.addEventListener('scroll', reposition, true);
    }
    document.addEventListener('pointerdown', outside);
    return () => {
      if (canUsePopover) {
        menu.hidePopover();
        window.removeEventListener('resize', reposition);
        window.removeEventListener('scroll', reposition, true);
      }
      document.removeEventListener('pointerdown', outside);
    };
  }, [open]);

  useLayoutEffect(() => {
    const menu = list.current;
    const option = menu?.children[current] as HTMLElement | undefined;
    if (!open || !menu || !option) return;
    const item = option.getBoundingClientRect();
    const viewport = menu.getBoundingClientRect();
    if (item.bottom > viewport.bottom) menu.scrollTop += item.bottom - viewport.bottom;
    else if (item.top < viewport.top) menu.scrollTop -= viewport.top - item.top;
  }, [current, open]);

  function reveal(index = Math.max(0, selected)) {
    setActive(Math.max(0, Math.min(options.length - 1, index)));
    setExpanded(true);
  }

  function dismiss() {
    search.current = { letters: '', at: 0 };
    setExpanded(false);
  }

  function choose(index: number) {
    const option = options[index];
    if (option && option.value !== value) onChange(option.value);
    dismiss();
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    switch (event.key) {
      case 'Escape':
        if (open) {
          event.preventDefault();
          event.stopPropagation();
          dismiss();
        }
        return;
      case 'Tab':
        if (open) choose(current);
        return;
      case 'ArrowDown':
      case 'ArrowUp':
        event.preventDefault();
        if (open && event.altKey && event.key === 'ArrowUp') choose(current);
        else reveal(open && !event.altKey ? current + (event.key === 'ArrowDown' ? 1 : -1) : undefined);
        return;
      case 'Home':
      case 'End':
        event.preventDefault();
        reveal(event.key === 'Home' ? 0 : options.length - 1);
        return;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (open) choose(current);
        else reveal();
        return;
    }
    if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
    const now = Date.now();
    const character = event.key.toLocaleLowerCase('uk-UA');
    const letters = now - search.current.at > 650 ? character : search.current.letters + character;
    search.current = { letters, at: now };
    const match = options.findIndex((option) => option.label.toLocaleLowerCase('uk-UA').startsWith(letters));
    if (match >= 0) {
      event.preventDefault();
      reveal(match);
    }
  }

  return (
    <div className={`vf-select${className ? ` ${className}` : ''}`}>
      <div className="vf-field-label">
        <span id={`${id}-label`}>{label}</span>
        {help && <FieldHelp name={label} text={help} />}
      </div>
      <button ref={trigger} id={inputId} type="button" className="vf-button vf-select-trigger"
        role="combobox" disabled={disabled || options.length === 0}
        aria-labelledby={`${id}-label ${id}-value`} aria-controls={`${id}-options`}
        aria-haspopup="listbox" aria-expanded={open}
        aria-required={required} aria-invalid={invalid}
        aria-activedescendant={open ? optionId(current) : undefined}
        onClick={() => { if (open) dismiss(); else reveal(); }}
        onBlur={() => { if (open) choose(current); }}
        onKeyDown={onKeyDown}>
        <span id={`${id}-value`}>{options[selected]?.label ?? placeholder}</span>
        <Icon name="chevron" />
      </button>
      {name && <input type="hidden" name={name} value={value} disabled={disabled} />}
      <ul ref={list} id={`${id}-options`} className="vf-select-options" role="listbox"
        aria-labelledby={`${id}-label`} popover={canUsePopover ? 'manual' : undefined} hidden={!open}>
        {options.map((option, index) => (
          // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- Keyboard focus stays on the combobox.
          <li id={optionId(index)} key={option.value} role="option" aria-selected={index === selected}
            data-active={index === current ? '' : undefined}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => { choose(index); trigger.current?.focus({ preventScroll: true }); }}>
            <span>{option.label}</span>
            {index === selected && <span className="vf-select-mark"><Icon name="check" /></span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
