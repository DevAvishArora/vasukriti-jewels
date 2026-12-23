// Which backend this build talks to.
//
// The production backend is used only when it is asked for: an explicit NEXT_PUBLIC_API_URL, or a
// Vercel production deployment (NEXT_PUBLIC_VERCEL_ENV === 'production'). Every other build talks to
// a non-production backend, so a preview or an unknown build can never create real orders or users:
//   - Vercel branch 'staging'      -> staging backend
//   - Vercel branch 'development'  -> dev backend
//   - any other Vercel preview     -> dev backend
//   - local `next dev` / `next start` without NEXT_PUBLIC_API_URL -> http://localhost:5001/api

const PRODUCTION_API_URL = 'https://vasukriti-backend-prod.onrender.com/api';
const STAGING_API_URL = 'https://vasukriti-backend-staging.onrender.com/api';
const DEV_API_URL = 'https://vasukriti-backend-dev.onrender.com/api';
const LOCAL_API_URL = 'http://localhost:5001/api';

export function getApiUrl(): string {
  // An explicit URL always wins (local runs, or a deployment configured by hand)
  const explicitUrl = process.env.NEXT_PUBLIC_API_URL;
  if (explicitUrl) return explicitUrl;

  const vercelEnv = process.env.NEXT_PUBLIC_VERCEL_ENV;
  if (vercelEnv === 'production') return PRODUCTION_API_URL;

  if (vercelEnv === 'preview' || vercelEnv === 'development') {
    const branch = process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_REF;
    if (branch === 'staging') return STAGING_API_URL;
    return DEV_API_URL;
  }

  // Not on Vercel and no explicit URL: a local build talks to a local backend
  return LOCAL_API_URL;
}

export const API_URL = getApiUrl();
