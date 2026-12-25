/**
 * When a failed token refresh means the session is over, and when it is only a passing fault.
 *
 * Only the server refusing the refresh token (400, 401 or 403 from the refresh endpoint), or there
 * being no refresh token at all, ends the session. A network error, a timeout, a 5xx (the API
 * restarting or waking from sleep), a 413 or a 429 keeps the session: the request fails with its
 * own message and the person stays signed in to try again.
 */
export interface RefreshFailure {
  readonly response?: { readonly status?: number } | null;
  readonly code?: string;
}

export const NO_REFRESH_TOKEN = 'NO_REFRESH_TOKEN';

export function refreshFailureEndsSession(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const failure = error as RefreshFailure;
  if (failure.code === NO_REFRESH_TOKEN) return true;
  const status = failure.response?.status;
  return status === 400 || status === 401 || status === 403;
}
