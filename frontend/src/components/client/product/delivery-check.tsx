'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Banknote, Loader2, MapPin } from 'lucide-react';
import { errorMessage } from '@/lib/api-error';
import { checkDelivery } from '@/lib/shipping-api';
import { estimateRange, PINCODE, rememberPincode, rememberedPincode, type DeliveryCheck } from '@/lib/shipping';

const ICON = { strokeWidth: 1.4, 'aria-hidden': true } as const;

type State =
  | { status: 'idle' }
  | { status: 'checking'; pincode: string }
  | { status: 'done'; result: DeliveryCheck }
  | { status: 'failed'; pincode: string; message: string };

/**
 * "Check delivery to your PIN" on the product page: whether the shop delivers there, whether
 * cash on delivery is possible, and the dates, from the server (lib/shipping.ts). Shown only when
 * the shop has the check (public settings `deliveryCheck`). The PIN last checked on this device is
 * checked again on arrival, so a returning shopper sees their dates at once.
 */
export function DeliveryCheckLine({
  productId,
  quantity,
  onResult,
}: Readonly<{ productId: string; quantity: number; onResult?: (result: DeliveryCheck | null) => void }>) {
  const inputId = useId();
  const [pincode, setPincode] = useState('');
  const [editing, setEditing] = useState(true);
  const [state, setState] = useState<State>({ status: 'idle' });
  const [inputError, setInputError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const run = async (pin: string) => {
    setState({ status: 'checking', pincode: pin });
    try {
      const result = await checkDelivery(pin, [{ product: productId, quantity }]);
      rememberPincode(pin);
      setState({ status: 'done', result });
      setEditing(false);
      onResult?.(result);
    } catch (error) {
      setState({ status: 'failed', pincode: pin, message: errorMessage(error, 'We could not check this PIN code just now. Please try again.') });
      onResult?.(null);
    }
  };

  // A PIN checked earlier on this device is checked again for this piece
  useEffect(() => {
    const remembered = rememberedPincode();
    if (!remembered) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the PIN is the browser's, after hydration
    setPincode(remembered);
    void run(remembered);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per piece
  }, [productId]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const pin = pincode.trim();
    if (!PINCODE.test(pin)) {
      setInputError('Enter a 6-digit PIN code.');
      inputRef.current?.focus();
      return;
    }
    setInputError(null);
    void run(pin);
  };

  const result = state.status === 'done' ? state.result : null;
  const range = result ? estimateRange(result.estimate) : null;

  return (
    <li className="flex items-start gap-3" data-testid="delivery-check">
      <MapPin className="mt-0.5 h-[18px] w-[18px] shrink-0 text-gilt-700" {...ICON} />
      <div className="min-w-0 flex-1 space-y-2">
        {editing || !result ? (
          <form onSubmit={submit} noValidate className="space-y-1.5">
            <label htmlFor={inputId} className="block">
              Check delivery to your PIN code
            </label>
            <div className="flex max-w-xs items-stretch gap-2">
              <input
                ref={inputRef}
                id={inputId}
                data-testid="delivery-check-input"
                inputMode="numeric"
                autoComplete="postal-code"
                maxLength={6}
                value={pincode}
                onChange={(e) => {
                  setPincode(e.target.value.replace(/\D/g, '').slice(0, 6));
                  setInputError(null);
                }}
                placeholder="e.g. 302001"
                aria-invalid={inputError ? true : undefined}
                aria-describedby={inputError ? `${inputId}-error` : undefined}
                className="sf-field min-h-11 min-w-0 flex-1 py-2"
              />
              <button type="submit" className="sf-btn sf-btn-line sf-btn-sm shrink-0" disabled={state.status === 'checking'}>
                {state.status === 'checking' ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
                Check
              </button>
            </div>
            {inputError && (
              <p id={`${inputId}-error`} className="text-sm text-ruby">
                {inputError}
              </p>
            )}
          </form>
        ) : null}

        <div aria-live="polite" data-testid="delivery-check-result">
          {state.status === 'failed' && <p className="text-sm text-ruby">{state.message}</p>}
          {result && result.serviceable === false && (
            <p className="text-ruby">
              Sorry, we do not deliver to <span className="tabular-nums">{result.pincode}</span> yet.
            </p>
          )}
          {result && result.serviceable !== false && (
            <div className="space-y-1">
              <p>
                {range ? (
                  <>
                    Delivery to <span className="tabular-nums">{result.pincode}</span>{' '}
                    {result.source === 'shiprocket' ? 'by' : 'usually'} <span className="text-jade-800">{range}</span>
                  </>
                ) : (
                  <>
                    We deliver to <span className="tabular-nums">{result.pincode}</span>
                  </>
                )}
              </p>
              {result.fallback && <p className="text-sm text-ink-muted">{result.message ?? 'We could not check this PIN code just now.'}</p>}
              {result.cod.available === true && (
                <p className="flex items-center gap-2 text-sm text-ink-muted">
                  <Banknote className="h-4 w-4 text-gilt-700" {...ICON} />
                  Cash on delivery available
                </p>
              )}
              {result.cod.available === false && <p className="text-sm text-ink-muted">Pay online for this PIN code: cash on delivery is not available there.</p>}
            </div>
          )}
          {result && !editing && (
            <button
              type="button"
              className="sf-link sf-hit mt-1"
              onClick={() => {
                setEditing(true);
                requestAnimationFrame(() => inputRef.current?.focus());
              }}
            >
              Change PIN code
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
