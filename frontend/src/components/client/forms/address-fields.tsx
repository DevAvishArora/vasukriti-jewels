'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Controller, useWatch, type UseFormReturn } from 'react-hook-form';
import { CheckCircle2, Loader2, LocateFixed } from 'lucide-react';
import { PhoneField } from '@/components/client/forms/phone-field';
import { INDIAN_STATES, PINCODE, type AddressFieldsValues } from '@/lib/address-form';
import { currentPosition, lookupPincode, lookupPlace } from '@/lib/address-lookup';

interface AddressFieldsProps {
  /** The form the fields belong to (its values include AddressFieldsValues). */
  readonly form: UseFormReturn<AddressFieldsValues>;
}

const ICON = { strokeWidth: 1.4, 'aria-hidden': true } as const;
const fieldError = 'mt-1.5 text-sm text-ruby';

type PinState =
  | { status: 'idle' }
  | { status: 'looking'; pin: string }
  | { status: 'found'; pin: string; place: string; localities: string[] }
  | { status: 'failed'; pin: string; message: string };

type LocateState = { status: 'idle' } | { status: 'locating' } | { status: 'done'; message: string } | { status: 'failed'; message: string };

/**
 * The delivery address fields (Operate mode: plain, familiar, fast to fill on a phone):
 *   - the phone with its country code (India by default), and why it is asked for;
 *   - "Use my current location": the browser's location, turned into an address by the shop's
 *     API (OpenStreetMap). It fills what it can; the shopper adds the house number;
 *   - the PIN code first among the place fields: six digits fill the city and state (India Post,
 *     through the shop's API) and offer the PIN's post offices as areas.
 * Everything stays editable and nothing depends on the lookups: when they fail the shopper types.
 */
export function AddressFields({ form }: AddressFieldsProps) {
  const {
    register,
    control,
    setValue,
    getValues,
    formState: { errors },
  } = form;
  const uid = useId();
  const pincode = useWatch({ control, name: 'pincode' }) ?? '';
  const [pin, setPin] = useState<PinState>({ status: 'idle' });
  const [locate, setLocate] = useState<LocateState>({ status: 'idle' });
  // What the lookups last wrote into city and state: a value the shopper typed is never replaced
  const autoFilled = useRef<{ city?: string; state?: string }>({});

  const fill = (field: 'city' | 'state', next: string, force = false) => {
    if (!next) return;
    const now = (getValues(field) ?? '').trim();
    if (force || !now || now === autoFilled.current[field]) {
      setValue(field, next, { shouldValidate: !!errors[field], shouldDirty: true });
      autoFilled.current[field] = next;
    }
  };

  // Six digits: look the PIN up once (Baymard: fill city and state as soon as the last digit is in)
  const trimmedPin = pincode.trim();
  useEffect(() => {
    if (!PINCODE.test(trimmedPin)) return;
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the lookup's own status line
    setPin({ status: 'looking', pin: trimmedPin });
    lookupPincode(trimmedPin).then((result) => {
      if (!active) return;
      if (result.ok) {
        fill('city', result.data.city);
        fill('state', result.data.state);
        const place = [result.data.city, result.data.state].filter(Boolean).join(', ');
        setPin({ status: 'found', pin: trimmedPin, place, localities: result.data.localities });
      } else {
        setPin({ status: 'failed', pin: trimmedPin, message: result.message });
      }
    });
    return () => {
      active = false;
    };
    // fill reads the form when the answer arrives; only a new PIN starts a lookup
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trimmedPin]);

  const pinNow = pin.status !== 'idle' && pin.pin === trimmedPin ? pin : null;

  const useMyLocation = async () => {
    setLocate({ status: 'locating' });
    const position = await currentPosition();
    if (!position.ok) {
      setLocate({ status: 'failed', message: position.message });
      return;
    }
    const place = await lookupPlace(position.lat, position.lon);
    if (!place.ok) {
      setLocate({ status: 'failed', message: place.message });
      return;
    }
    const found = place.data;
    if (!found.inIndia) {
      setLocate({ status: 'failed', message: 'You seem to be outside India. We deliver within India: please type the delivery address.' });
      return;
    }
    const empty = (field: 'addressLine1' | 'addressLine2') => !(getValues(field) ?? '').trim();
    if (found.addressLine1 && empty('addressLine1')) setValue('addressLine1', found.addressLine1, { shouldDirty: true, shouldValidate: !!errors.addressLine1 });
    if (found.addressLine2 && empty('addressLine2')) setValue('addressLine2', found.addressLine2, { shouldDirty: true });
    fill('city', found.city, true);
    fill('state', found.state, true);
    if (found.pincode) setValue('pincode', found.pincode, { shouldDirty: true, shouldValidate: !!errors.pincode });
    setLocate({ status: 'done', message: 'Filled from your location. Please add your house or flat number and check the rest.' });
  };

  const localitiesId = `${uid}-areas`;
  const statesId = `${uid}-states`;

  return (
    <div className="space-y-5">
      <div>
        <label htmlFor="fullName" className="sf-label">Full Name *</label>
        <input id="fullName" {...register('fullName')} placeholder="Name of the person receiving it" autoComplete="name" aria-invalid={!!errors.fullName} className="sf-field" />
        {errors.fullName && <p className={fieldError}>{errors.fullName.message}</p>}
      </div>

      <Controller
        control={control}
        name="phone"
        render={({ field }) => (
          <PhoneField
            id="phone"
            label="Phone Number"
            required
            value={field.value ?? ''}
            onChange={field.onChange}
            onBlur={field.onBlur}
            error={errors.phone?.message}
            hint="Only for delivery: the courier may call or text about your order."
          />
        )}
      />

      <div className="border-t border-rule pt-5">
        <button type="button" onClick={useMyLocation} disabled={locate.status === 'locating'} className="sf-btn sf-btn-line sf-btn-sm w-full sm:w-auto">
          {locate.status === 'locating' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <LocateFixed className="h-4 w-4" {...ICON} />}
          {locate.status === 'locating' ? 'Finding your address…' : 'Use my current location'}
        </button>
        <p role="status" aria-live="polite" className={`mt-2 text-sm ${locate.status === 'failed' ? 'text-ruby' : 'text-ink-muted'}`}>
          {locate.status === 'done' || locate.status === 'failed' ? locate.message : 'Optional. Or fill in the address below.'}
        </p>
      </div>

      <div>
        <label htmlFor="pincode" className="sf-label">Pincode *</label>
        <input
          id="pincode"
          {...register('pincode')}
          placeholder="6-digit PIN code"
          inputMode="numeric"
          autoComplete="postal-code"
          maxLength={6}
          aria-invalid={!!errors.pincode}
          aria-describedby={`${uid}-pin-status`}
          className="sf-field sm:max-w-[14rem]"
        />
        {errors.pincode ? (
          <p className={fieldError}>{errors.pincode.message}</p>
        ) : (
          <p id={`${uid}-pin-status`} role="status" aria-live="polite" className="mt-1.5 flex min-h-5 items-center gap-1.5 text-sm text-ink-muted" data-testid="pincode-status">
            {pinNow?.status === 'looking' && (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Looking up {pinNow.pin}…
              </>
            )}
            {pinNow?.status === 'found' && (
              <>
                <CheckCircle2 className="h-4 w-4 text-jade-800" {...ICON} /> {pinNow.place}
              </>
            )}
            {pinNow?.status === 'failed' && <span>{pinNow.message}</span>}
            {!pinNow && 'City and state fill in from the PIN code.'}
          </p>
        )}
      </div>

      <div>
        <label htmlFor="addressLine1" className="sf-label">Address Line 1 *</label>
        <input id="addressLine1" {...register('addressLine1')} placeholder="House or flat no., building, street" autoComplete="address-line1" aria-invalid={!!errors.addressLine1} className="sf-field" />
        {errors.addressLine1 && <p className={fieldError}>{errors.addressLine1.message}</p>}
      </div>

      <div>
        <label htmlFor="addressLine2" className="sf-label">Address Line 2</label>
        <input
          id="addressLine2"
          {...register('addressLine2')}
          placeholder="Area, landmark (optional)"
          autoComplete="address-line2"
          list={pinNow?.status === 'found' && pinNow.localities.length > 0 ? localitiesId : undefined}
          className="sf-field"
        />
        {pinNow?.status === 'found' && pinNow.localities.length > 0 && (
          <datalist id={localitiesId}>
            {pinNow.localities.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        )}
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="city" className="sf-label">City *</label>
          <input id="city" {...register('city')} placeholder="City or district" autoComplete="address-level2" aria-invalid={!!errors.city} className="sf-field" />
          {errors.city && <p className={fieldError}>{errors.city.message}</p>}
        </div>
        <div>
          <label htmlFor="state" className="sf-label">State *</label>
          <input id="state" {...register('state')} placeholder="State" autoComplete="address-level1" list={statesId} aria-invalid={!!errors.state} className="sf-field" />
          <datalist id={statesId}>
            {INDIAN_STATES.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          {errors.state && <p className={fieldError}>{errors.state.message}</p>}
        </div>
      </div>
    </div>
  );
}
