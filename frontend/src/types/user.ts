export interface User {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
  role: 'customer' | 'admin' | 'staff';
  avatar?: string;
  isVerified: boolean;
  addresses?: Address[];
  wishlist?: string[];
  /** When the account was created (ISO date), as the API sends it. */
  createdAt?: string;
}

export interface Address {
  _id?: string;
  label: 'home' | 'work' | 'other';
  fullName: string;
  phone: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  pincode: string;
  isDefault: boolean;
}

export interface AuthState {
  user: User | null;
  token: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
}

export interface LoginCredentials {
  email: string;
  password: string;
  /** The emailed one-time code, needed only while password sign-in for the email is paused */
  code?: string;
}

export interface RegisterData {
  fullName: string;
  email: string;
  password: string;
  phone?: string;
}
