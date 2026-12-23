import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { API_URL } from './api-config';

/**
 * The app's one HTTP client. lib/axios.ts re-exports it, so every caller shares:
 *   - the Bearer token from localStorage,
 *   - one token refresh on a 401 (concurrent 401s wait for the same refresh),
 *   - on a failed refresh, only the auth keys are removed (never the cart or wishlist), and an
 *     'auth:expired' event tells the auth store to log out,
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

let refreshPromise: Promise<string> | null = null;

/** Exchanges the stored refresh token for a new access token, once for all waiting requests. */
function refreshAccessToken(): Promise<string> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const refreshToken = globalThis.window.localStorage.getItem('refreshToken');
      if (!refreshToken) throw new Error('Your session has ended. Please log in again.');
      const response = await axios.post(`${API_URL}/auth/refresh-token`, { refreshToken });
      const { token, refreshToken: newRefreshToken } = response.data.data;
      globalThis.window.localStorage.setItem('token', token);
      globalThis.window.localStorage.setItem('refreshToken', newRefreshToken);
      return token as string;
    })().finally(() => {
      refreshPromise = null;
    });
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

const AUTH_ENDPOINTS = ['/auth/login', '/auth/register', '/auth/refresh-token'];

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
    } catch {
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
