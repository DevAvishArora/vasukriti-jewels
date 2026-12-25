import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import axiosInstance, { AUTH_EXPIRED_EVENT, abortTokenRefresh } from '@/lib/axios-instance';
import type { User, AuthState, LoginCredentials, RegisterData } from '@/types';

interface AuthStore extends AuthState {
  setAuth: (user: User, token: string, refreshToken: string) => void;
  login: (credentials: LoginCredentials) => Promise<void>;
  register: (data: RegisterData) => Promise<void>;
  googleLogin: (credential: string) => Promise<void>;
  logout: () => void;
  checkAuth: () => Promise<void>;
  updateUser: (user: User) => void;
}

export const useAuthStore = create<AuthStore>()(
  persist(
    (set) => ({
      user: null,
      token: null,
      refreshToken: null,
      isAuthenticated: false,
      isLoading: false,

      setAuth: (user, token, refreshToken) => {
        // A refresh started by the previous session must not write over this change
        abortTokenRefresh();
        localStorage.setItem('token', token);
        localStorage.setItem('refreshToken', refreshToken);
        set({
          user,
          token,
          refreshToken,
          isAuthenticated: true,
        });
      },

      login: async (credentials) => {
        // A refresh started by the previous session must not write over this change
        abortTokenRefresh();
        set({ isLoading: true });
        try {
          const response = await axiosInstance.post('/auth/login', credentials);
          const { user, token, refreshToken } = response.data.data;
          
          localStorage.setItem('token', token);
          localStorage.setItem('refreshToken', refreshToken);
          
          set({
            user,
            token,
            refreshToken,
            isAuthenticated: true,
            isLoading: false,
          });
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      register: async (data) => {
        // A refresh started by the previous session must not write over this change
        abortTokenRefresh();
        set({ isLoading: true });
        try {
          const response = await axiosInstance.post('/auth/register', data);
          const { user, token, refreshToken } = response.data.data;
          
          localStorage.setItem('token', token);
          localStorage.setItem('refreshToken', refreshToken);
          
          set({
            user,
            token,
            refreshToken,
            isAuthenticated: true,
            isLoading: false,
          });
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      googleLogin: async (credential) => {
        // A refresh started by the previous session must not write over this change
        abortTokenRefresh();
        set({ isLoading: true });
        try {
          const response = await axiosInstance.post('/auth/google', { credential });
          const { user, token, refreshToken } = response.data.data;
          localStorage.setItem('token', token);
          localStorage.setItem('refreshToken', refreshToken);
          set({ user, token, refreshToken, isAuthenticated: true, isLoading: false });
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      logout: () => {
        // A refresh started by the previous session must not write over this change
        abortTokenRefresh();
        // End the session on the server too, so its tokens stop working everywhere. Best effort:
        // the device is signed out at once whatever the answer.
        const refreshToken = localStorage.getItem('refreshToken');
        const token = localStorage.getItem('token');
        if (refreshToken || token) {
          axiosInstance
            .post('/auth/logout', { refreshToken: refreshToken ?? undefined }, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined)
            .catch(() => {
              // Offline or the server asleep: the refresh token is gone from this device anyway
            });
        }
        // Only the session keys: the cart and wishlist stay
        localStorage.removeItem('token');
        localStorage.removeItem('refreshToken');
        set({
          user: null,
          token: null,
          refreshToken: null,
          isAuthenticated: false,
        });
      },

      checkAuth: async () => {
        if (globalThis.window === undefined) return;
        
        const token = localStorage.getItem('token');
        const startedRefreshToken = localStorage.getItem('refreshToken');
        if (!token) {
          set({ isAuthenticated: false, user: null });
          return;
        }

        try {
          const response = await axiosInstance.get('/auth/me');
          const { user } = response.data.data;
          set({
            user,
            token,
            isAuthenticated: true,
          });
        } catch (error) {
          // A network error or a server fault is not a logout: keep the session and try again later
          const status = (error as { response?: { status?: number } }).response?.status;
          if (status !== 401 && status !== 403) return;
          // Another login or a logout happened meanwhile: that newer session is not ours to clear
          if (
            localStorage.getItem('token') !== token ||
            localStorage.getItem('refreshToken') !== startedRefreshToken
          ) {
            return;
          }
          localStorage.removeItem('token');
          localStorage.removeItem('refreshToken');
          set({
            user: null,
            token: null,
            refreshToken: null,
            isAuthenticated: false,
          });
        }
      },

      updateUser: (user) => {
        set({ user });
      },
    }),
    {
      name: 'auth-storage',
      // The tokens live only under their own localStorage keys (the API client rotates them there);
      // a second copy here would go stale after every refresh
      partialize: (state) => ({
        user: state.user,
        isAuthenticated: state.isAuthenticated,
      }),
    }
  )
);

// The API client ends the session when a token refresh fails; mirror that in the store
if (globalThis.window !== undefined) {
  globalThis.window.addEventListener(AUTH_EXPIRED_EVENT, () => {
    useAuthStore.setState({ user: null, token: null, refreshToken: null, isAuthenticated: false });
  });
}

