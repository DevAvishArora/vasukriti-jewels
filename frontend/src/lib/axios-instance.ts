import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { API_URL } from './api-config';
import { NO_REFRESH_TOKEN, refreshFailureEndsSession } from './session-end';

/**
 * The app's one HTTP client. lib/axios.ts re-exports it, so every caller shares:
 *   - the Bearer token from localStorage,
 *   - one token refresh on a 401 (concurrent 401s wait for the same refresh),
 *   - only a refresh the server refuses (401/403, or no refresh token) ends the session: then only
 *     the auth keys are removed (never the cart or wishlist), and an 'auth:expired' event tells
 *     the auth store to log out. A network error, timeout or 5xx during a refresh (the API waking
 *     or restarting) keeps the session, and the request fails with its own message,
 *   - rejections are the AxiosError with `message` set to the server's message, so both
 *     `error.message` and `error.response?.data?.message` show what the server said.
 */

/** The localStorage keys that hold the session. Nothing else is removed when a session ends. */
export const AUTH_STORAGE_KEYS = ['token', 'refreshToken', 'user', 'auth-storage'] as const;

export const AUTH_EXPIRED_EVENT = 'auth:expired';

/** Removes the session from localStorage and tells the auth store. Cart and wishlist are kept. */
export function clearStoredSession(): void {
  if (globalThis.window === undefined) return;
  for (const key of AUTH_STORAGE_KEYS) {
    globalThis.window.localStorage.removeItem(key);
  }
  globalThis.window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
}

const axiosInstance = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true,
});

type RetriableConfig = InternalAxiosRequestConfig & { _retry?: boolean };

/**
 * The session changed (logout, or another login) while a refresh was in flight. The refresh's
 * result belongs to the old session and is dropped; the new session must not be cleared.
 */
export class SessionChangedError extends Error {
  constructor() {
    super('Your session changed. Please try again.');
    this.name = 'SessionChangedError';
  }
}

/** How long a token refresh may take before it counts as a network fault (the session is kept). */
const REFRESH_TIMEOUT_MS = 70_000;

let refreshPromise: Promise<string> | null = null;
let refreshAbort: AbortController | null = null;

/**
 * Cancels a token refresh in flight. The auth store calls it on login, register and logout, so
 * the old session's refresh can never write its tokens over the new session.
 */
export function abortTokenRefresh(): void {
  refreshAbort?.abort();
  refreshAbort = null;
  refreshPromise = null;
}

/**
 * Exchanges the stored refresh token for a new access token. Concurrent 401s share one refresh.
 * The new tokens are written only if localStorage still holds the refresh token that was sent,
 * so a logout or another login during the request is never undone.
 */
function refreshAccessToken(): Promise<string> {
  if (!refreshPromise) {
    const controller = new AbortController();
    refreshAbort = controller;
    const promise = (async () => {
      const storage = globalThis.window.localStorage;
      const sentRefreshToken = storage.getItem('refreshToken');
      if (!sentRefreshToken) {
        throw Object.assign(new Error('Your session has ended. Please log in again.'), { code: NO_REFRESH_TOKEN });
      }
      let response;
      try {
        response = await axios.post(
          `${API_URL}/auth/refresh-token`,
          { refreshToken: sentRefreshToken },
          // A sleeping API can take a while to wake; past this the refresh is a passing fault
          { signal: controller.signal, timeout: REFRESH_TIMEOUT_MS }
        );
      } catch (error) {
        if (controller.signal.aborted || storage.getItem('refreshToken') !== sentRefreshToken) {
          throw new SessionChangedError();
        }
        throw error;
      }
      if (controller.signal.aborted || storage.getItem('refreshToken') !== sentRefreshToken) {
        throw new SessionChangedError();
      }
      const { token, refreshToken: newRefreshToken } = response.data.data;
      storage.setItem('token', token);
      storage.setItem('refreshToken', newRefreshToken);
      return token as string;
    })().finally(() => {
      if (refreshPromise === promise) refreshPromise = null;
      if (refreshAbort === controller) refreshAbort = null;
    });
    refreshPromise = promise;
  }
  return refreshPromise;
}

/** The server's message for a failed request, or a plain-language fallback. */
function serverMessage(error: AxiosError): string {
  const data = error.response?.data as { message?: unknown } | string | undefined;
  if (data && typeof data === 'object' && typeof data.message === 'string' && data.message) {
    return data.message;
  }
  if (typeof data === 'string' && data.trim() && data.length < 300) return data.trim();
  if (error.response?.status === 429) return 'Too many attempts. Please wait a few minutes and try again.';
  if (!error.response) return 'Could not reach the server. Check your connection and try again.';
  return error.message || 'Something went wrong. Please try again.';
}

/** Rejects with the AxiosError itself, its message replaced by the server's message. */
function rejectWithServerMessage(error: unknown): Promise<never> {
  if (axios.isAxiosError(error)) {
    error.message = serverMessage(error);
  }
  return Promise.reject(error);
}

const AUTH_ENDPOINTS = ['/auth/login', '/auth/register', '/auth/refresh-token', '/auth/google', '/auth/logout'];

axiosInstance.interceptors.request.use((config) => {
  if (globalThis.window !== undefined) {
    const token = globalThis.window.localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
});

axiosInstance.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as RetriableConfig | undefined;
    const isAuthEndpoint = AUTH_ENDPOINTS.some((path) => originalRequest?.url?.includes(path));

    if (
      error.response?.status !== 401 ||
      !originalRequest ||
      originalRequest._retry ||
      isAuthEndpoint ||
      globalThis.window === undefined
    ) {
      return rejectWithServerMessage(error);
    }

    // A guest's request (no token at all) is simply unauthorised: nothing to refresh or clear
    if (!globalThis.window.localStorage.getItem('token') && !globalThis.window.localStorage.getItem('refreshToken')) {
      return rejectWithServerMessage(error);
    }

    originalRequest._retry = true;
    try {
      const token = await refreshAccessToken();
      originalRequest.headers.Authorization = `Bearer ${token}`;
      return axiosInstance(originalRequest);
    } catch (refreshError) {
      // Another session took over while refreshing, or the refresh met a passing fault (network,
      // timeout, the API restarting): keep the session and fail only this request
      if (refreshError instanceof SessionChangedError) {
        return rejectWithServerMessage(error);
      }
      // The refresh's own failure (a 5xx or no answer) is the reason, never the stale 401, so no
      // caller mistakes a passing fault for a refused session
      if (!refreshFailureEndsSession(refreshError)) {
        return rejectWithServerMessage(axios.isAxiosError(refreshError) ? refreshError : error);
      }
      clearStoredSession();
      const path = globalThis.window.location.pathname;
      if (path.startsWith('/admin')) {
        globalThis.window.location.href = `/login?redirect=${encodeURIComponent(path)}`;
      }
      return rejectWithServerMessage(error);
    }
  }
);

export default axiosInstance;
