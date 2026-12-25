/**
 * Address help for the forms, through the shop's own API (backend/src/routes/location.routes.js),
 * which asks India Post (PIN codes) and OpenStreetMap Nominatim (a point) and caches the answers.
 * Every failure resolves to a message: the form then simply stays open for typing by hand.
 */
import axiosInstance from '@/lib/axios-instance';
import { errorMessage } from '@/lib/api-error';

export interface PincodeInfo {
  pincode: string;
  city: string;
  district: string;
  state: string;
  localities: string[];
}

export interface PlaceAddress {
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  pincode: string;
  country: string;
  inIndia: boolean;
}

export type Lookup<T> = { ok: true; data: T } | { ok: false; message: string };

const LOOKUP_TIMEOUT_MS = 8000;

/** The PIN's city, state and post offices. */
export async function lookupPincode(pin: string): Promise<Lookup<PincodeInfo>> {
  try {
    const response = await axiosInstance.get(`/location/pincode/${encodeURIComponent(pin)}`, { timeout: LOOKUP_TIMEOUT_MS });
    return { ok: true, data: response.data.data as PincodeInfo };
  } catch (error) {
    return { ok: false, message: errorMessage(error, 'We could not look up this PIN code. Please type your city and state.') };
  }
}

/** The address at a point; the point goes in the body, never the URL (see the route). */
export async function lookupPlace(lat: number, lon: number): Promise<Lookup<PlaceAddress>> {
  try {
    const response = await axiosInstance.post('/location/reverse', { lat, lon }, { timeout: LOOKUP_TIMEOUT_MS });
    return { ok: true, data: response.data.data as PlaceAddress };
  } catch (error) {
    return { ok: false, message: errorMessage(error, 'We could not find your address. Please type it.') };
  }
}

export type PositionResult = { ok: true; lat: number; lon: number } | { ok: false; message: string };

/** Asks the browser where the shopper is (once, with their permission). */
export function currentPosition(): Promise<PositionResult> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve({ ok: false, message: 'This browser cannot share your location. Please type your address.' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ ok: true, lat: position.coords.latitude, lon: position.coords.longitude }),
      (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          resolve({
            ok: false,
            message: 'Location permission was not given. You can allow it in your browser settings, or type your address.',
          });
        } else if (error.code === error.TIMEOUT) {
          resolve({ ok: false, message: 'Finding your location took too long. Please try again, or type your address.' });
        } else {
          resolve({ ok: false, message: 'Your location could not be found. Please type your address.' });
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    );
  });
}
