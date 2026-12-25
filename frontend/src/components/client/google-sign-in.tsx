'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * "Continue with Google", with Google Identity Services.
 *
 * Google's button gives the browser an ID token (a JWT Google signs); onCredential sends it to the
 * API (POST /auth/google), which checks it with Google's keys. Nothing renders, and Google's
 * script is never loaded, when NEXT_PUBLIC_GOOGLE_CLIENT_ID is not set at build time.
 */

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? '';
const SCRIPT_URL = 'https://accounts.google.com/gsi/client';

interface CredentialResponse {
  credential?: string;
}

interface GoogleIdentity {
  accounts: {
    id: {
      initialize: (options: {
        client_id: string;
        callback: (response: CredentialResponse) => void;
        ux_mode?: 'popup' | 'redirect';
        auto_select?: boolean;
        cancel_on_tap_outside?: boolean;
        context?: 'signin' | 'signup' | 'use';
      }) => void;
      renderButton: (
        parent: HTMLElement,
        options: { theme?: string; size?: string; text?: string; shape?: string; width?: number; logo_alignment?: string }
      ) => void;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleIdentity;
  }
}

let scriptPromise: Promise<void> | null = null;

/** Loads Google's script once per page; a failed load can be tried again. */
function loadGoogleScript(): Promise<void> {
  if (globalThis.window.google?.accounts?.id) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = SCRIPT_URL;
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => {
        scriptPromise = null;
        script.remove();
        reject(new Error('Google sign-in could not be loaded'));
      };
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

/** True when this build has a Google client id, i.e. the button will render. */
export const isGoogleSignInEnabled = CLIENT_ID !== '';

export function GoogleSignInButton({
  context,
  onCredential,
  onError,
}: {
  context: 'signin' | 'signup';
  onCredential: (credential: string) => Promise<void> | void;
  onError: (message: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  // The latest handlers, without re-running the effect (and re-rendering Google's button)
  const handlers = useRef({ onCredential, onError });
  useEffect(() => {
    handlers.current = { onCredential, onError };
  });

  useEffect(() => {
    if (!CLIENT_ID) return;
    let cancelled = false;
    loadGoogleScript()
      .then(() => {
        const google = globalThis.window.google;
        const container = containerRef.current;
        if (cancelled || !google || !container) return;
        google.accounts.id.initialize({
          client_id: CLIENT_ID,
          ux_mode: 'popup',
          auto_select: false,
          cancel_on_tap_outside: true,
          context,
          callback: (response) => {
            if (!response.credential) {
              handlers.current.onError('Google sign-in was cancelled. Please try again.');
              return;
            }
            Promise.resolve(handlers.current.onCredential(response.credential)).catch(() => {
              // onCredential reports its own errors
            });
          },
        });
        google.accounts.id.renderButton(container, {
          theme: 'outline',
          size: 'large',
          shape: 'rectangular',
          text: context === 'signup' ? 'signup_with' : 'continue_with',
          logo_alignment: 'center',
          width: Math.min(400, Math.max(200, Math.floor(container.getBoundingClientRect().width) || 320)),
        });
      })
      .catch(() => {
        if (!cancelled) setUnavailable(true);
      });
    return () => {
      cancelled = true;
    };
  }, [context]);

  if (!CLIENT_ID) return null;

  return (
    <div data-testid="google-sign-in" className="flex min-h-[44px] w-full flex-col items-center justify-center">
      <div ref={containerRef} className="flex w-full justify-center" />
      {unavailable && (
        <p className="text-xs text-ink-muted" role="status">
          Google sign-in could not be loaded. Use your email and password instead.
        </p>
      )}
    </div>
  );
}
