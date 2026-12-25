'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import {
  DEFAULT_COUNTRY,
  formatAsTyped,
  phoneCountries,
  phoneFieldValue,
  searchCountries,
  splitPhone,
  type CountryCode,
} from '@/lib/phone';
import { getCountryCallingCode } from 'libphonenumber-js/mobile';

interface PhoneFieldProps {
  readonly id: string;
  readonly label: string;
  /** The form value: "+91 98765 43210" as typed, a stored number (E.164 or 10 digits), or "". */
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onBlur?: () => void;
  readonly error?: string;
  /** A line under the field saying why the number is asked for. */
  readonly hint?: string;
  readonly required?: boolean;
  readonly disabled?: boolean;
  readonly name?: string;
}

const ICON = { strokeWidth: 1.4, 'aria-hidden': true } as const;

/**
 * A phone number with its country: a country button (India, +91, by default) that opens a
 * searchable list, and the number itself. The value given to the form is "+<code> <number>";
 * lib/phone.ts checks it with the backend's rules (mobile numbers, stored as E.164).
 *
 * The browser's autofill (autocomplete="tel") and a pasted "+44 ..." number move the country to
 * the number's own. The list is a listbox driven from a search field (arrow keys, Enter,
 * Escape), and closes when focus or a tap leaves it.
 */
export function PhoneField({ id, label, value, onChange, onBlur, error, hint, required = false, disabled = false, name }: PhoneFieldProps) {
  const initial = splitPhone(value);
  const [country, setCountry] = useState<CountryCode>(initial.country);
  const [national, setNational] = useState(initial.national);
  // The value this field last gave the form: a different one arriving is a change from outside
  // (a saved address chosen, the form reset), and is split into country and number again
  const [emitted, setEmitted] = useState(value);
  if (value !== emitted) {
    const next = splitPhone(value, country);
    // A shared calling code (+1, +44, +7) keeps the country the shopper chose
    const keep = value.trim().startsWith(`+${getCountryCallingCode(country)}`) ? country : next.country;
    setCountry(keep);
    setNational(next.national);
    setEmitted(value);
  }

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const uid = useId();
  const listId = `${uid}-countries`;
  const hintId = `${uid}-hint`;
  const errorId = `${uid}-error`;

  const results = open ? searchCountries(query) : [];
  const current = phoneCountries().find((c) => c.code === country) ?? { code: DEFAULT_COUNTRY, dial: '91', name: 'India' };

  const emit = (nextCountry: CountryCode, nextNational: string) => {
    const next = phoneFieldValue(nextCountry, nextNational);
    setEmitted(next);
    onChange(next);
  };

  const typeNumber = (raw: string) => {
    // A full number with its code (autofill, paste) carries its own country
    if (raw.trim().startsWith('+') && raw.replace(/\D/g, '').length >= 8) {
      const split = splitPhone(raw, country);
      setCountry(split.country);
      setNational(split.national);
      emit(split.country, split.national);
      return;
    }
    setNational(raw);
    emit(country, raw);
  };

  const choose = (code: CountryCode) => {
    setCountry(code);
    setOpen(false);
    setQuery('');
    emit(code, national);
    buttonRef.current?.focus();
  };

  // Focus the search when the list opens; close it when a tap lands outside the field
  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open]);

  // Keep the highlighted country in view
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const onSearchKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((i) => Math.min(results.length - 1, i + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (results[active]) choose(results[active].code);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      setQuery('');
      buttonRef.current?.focus();
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  };

  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div ref={wrapRef} className="relative">
      <label htmlFor={id} className="sf-label">
        {label}
        {required ? ' *' : ''}
      </label>
      <div className={`flex border bg-paper transition-[border-color,box-shadow] focus-within:border-jade-800 focus-within:shadow-[0_0_0_3px_rgb(14_59_46/0.12)] ${error ? 'border-ruby' : 'border-rule hover:border-[#cdbb97]'}`}>
        <button
          ref={buttonRef}
          type="button"
          disabled={disabled}
          onClick={() => {
            setActive(Math.max(0, phoneCountries().findIndex((c) => c.code === country)));
            setOpen((o) => !o);
          }}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          // The name holds the visible "IN +91" (WCAG label-in-name), then the country's name
          aria-label={`Country code: ${current.code} +${current.dial}, ${current.name}`}
          data-testid="phone-country"
          className="flex min-h-12 shrink-0 items-center gap-1.5 border-r border-rule pl-3 pr-2.5 text-ink transition-colors hover:bg-ivory disabled:opacity-55"
        >
          <span className="font-label text-xs tracking-[0.12em] text-ink-muted">{current.code}</span>{' '}
          <span className="tabular-nums">+{current.dial}</span>
          <ChevronDown className={`h-3.5 w-3.5 text-jade-800 transition-transform ${open ? 'rotate-180' : ''}`} {...ICON} />
        </button>
        <input
          id={id}
          name={name ?? id}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={national}
          disabled={disabled}
          placeholder={country === 'IN' ? '98765 43210' : 'Mobile number'}
          onChange={(event) => typeNumber(event.target.value)}
          onBlur={() => {
            const formatted = formatAsTyped(country, national);
            if (formatted !== national) {
              setNational(formatted);
              emit(country, formatted);
            }
            onBlur?.();
          }}
          aria-invalid={!!error}
          aria-required={required || undefined}
          aria-describedby={describedBy}
          className="min-h-12 w-full min-w-0 bg-transparent px-3 text-base text-ink outline-none placeholder:text-[#6b716c] disabled:opacity-55"
        />
      </div>
      {hint && !error && (
        <p id={hintId} className="mt-1.5 text-sm text-ink-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="mt-1.5 text-sm text-ruby" role="alert">
          {error}
        </p>
      )}

      {open && (
        <div className="sf-panel absolute left-0 right-0 z-40 mt-1 shadow-[0_18px_40px_-24px_rgb(6_28_21/0.45)] sm:right-auto sm:w-80">
          <div className="flex items-center gap-2 border-b border-rule px-3">
            <Search className="h-4 w-4 shrink-0 text-ink-muted" {...ICON} />
            <input
              ref={searchRef}
              type="search"
              role="combobox"
              aria-label="Search countries"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={results[active] ? `${uid}-c-${results[active].code}` : undefined}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={onSearchKey}
              placeholder="Country or code"
              className="min-h-12 w-full bg-transparent text-base outline-none placeholder:text-[#6b716c]"
            />
          </div>
          <ul ref={listRef} id={listId} role="listbox" aria-label="Countries" className="max-h-64 overflow-y-auto overscroll-contain py-1">
            {results.length === 0 && <li className="px-4 py-3 text-sm text-ink-muted">No country matches</li>}
            {results.map((c, index) => {
              const selected = c.code === country;
              return (
                <li
                  key={c.code}
                  id={`${uid}-c-${c.code}`}
                  role="option"
                  aria-selected={selected}
                  data-index={index}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => choose(c.code)}
                  onPointerMove={() => setActive(index)}
                  className={`flex min-h-11 cursor-pointer items-center gap-3 px-4 text-sm ${index === active ? 'bg-ivory text-jade-800' : 'text-ink'}`}
                >
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  <span className="tabular-nums text-ink-muted">+{c.dial}</span>
                  <Check className={`h-4 w-4 text-jade-800 ${selected ? '' : 'invisible'}`} {...ICON} />
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
