import type { NextConfig } from "next";

/**
 * Security headers for every page.
 *
 * Content-Security-Policy: scripts only from this site, Razorpay checkout and Google sign-in;
 * connections only to the shop's API, Razorpay, Google and the 3D assets; no framing of the shop
 * by other sites; no plugins; forms post only here or to Razorpay.
 *
 * 'unsafe-inline' stays in script-src: Next.js puts its page data in inline scripts, and the
 * only way to avoid it is a per-request nonce, which makes every page render on each request
 * (the storefront pages are cached today, and the API sleeps when idle). The policy still stops
 * scripts from other sites and limits where an injected script could send data with fetch.
 * Sign-in tokens stay in localStorage for the same cross-site reason (see the security report).
 */
const apiOrigins = (): string[] => {
  const origins = new Set([
    'https://vasukriti-backend-prod.onrender.com',
    'https://vasukriti-backend-staging.onrender.com',
    'https://vasukriti-backend-dev.onrender.com',
  ]);
  const explicit = process.env.NEXT_PUBLIC_API_URL;
  if (explicit) {
    try {
      origins.add(new URL(explicit).origin);
    } catch {
      // Not a URL: lib/api-config.ts uses it as given, and the browser will refuse it anyway
    }
  }
  // A local build without NEXT_PUBLIC_API_URL talks to a local backend (lib/api-config.ts)
  if (!process.env.VERCEL_ENV) origins.add('http://localhost:5001');
  return [...origins];
};

const isDev = process.env.NODE_ENV === 'development';

const contentSecurityPolicy = [
  "default-src 'self'",
  [
    "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
    // React's development tools evaluate code; production never does
    isDev ? "'unsafe-eval'" : '',
    'https://checkout.razorpay.com https://*.razorpay.com https://accounts.google.com/gsi/client',
  ]
    .filter(Boolean)
    .join(' '),
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
  "img-src 'self' data: blob: https://res.cloudinary.com https://images.unsplash.com https://*.razorpay.com https://*.googleusercontent.com https://accounts.google.com",
  "font-src 'self' data:",
  [
    "connect-src 'self'",
    ...apiOrigins(),
    'https://*.razorpay.com https://accounts.google.com https://res.cloudinary.com',
    // 3D viewer: sample models, environment maps and the Draco decoder
    'https://cdn.jsdelivr.net https://raw.githack.com https://www.gstatic.com',
  ].join(' '),
  "media-src 'self' blob: https://res.cloudinary.com",
  "worker-src 'self' blob:",
  'frame-src https://*.razorpay.com https://accounts.google.com',
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://*.razorpay.com",
  "frame-ancestors 'none'",
  // Only on Vercel (https); a local http build must keep talking to its http API
  process.env.VERCEL_ENV ? 'upgrade-insecure-requests' : '',
]
  .filter(Boolean)
  .join('; ');

const SECURITY_HEADERS = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Location stays available to the shop itself (address autofill); camera and microphone are off
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self), payment=(self "https://api.razorpay.com")' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
  // Google's sign-in popup talks back to this window
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
];

const nextConfig: NextConfig = {
  /* config options here */
  reactCompiler: true,

  // lib/api-config.ts picks the backend from these. Vercel always sets VERCEL_ENV and
  // VERCEL_GIT_COMMIT_REF at build time; copying them here means the choice does not depend on the
  // project's "expose system environment variables" switch.
  env: {
    NEXT_PUBLIC_VERCEL_ENV: process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.VERCEL_ENV || '',
    NEXT_PUBLIC_VERCEL_GIT_COMMIT_REF:
      process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_REF || process.env.VERCEL_GIT_COMMIT_REF || '',
  },

  // Optimize images. Cloudinary uploads on the storefront are resized by Cloudinary itself
  // (lib/image-loader.ts); the optimiser serves the rest. It only fetches from the hosts the
  // shop's images live on, over https: any host over http or https made it an open proxy.
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'res.cloudinary.com' },
      // The sample data's images (backend seed scripts)
      { protocol: 'https', hostname: 'images.unsplash.com' },
    ],
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    // Optimised copies are kept a day (was 60 s): uploads get a new URL when they change
    minimumCacheTTL: 86400,
  },
  
  // Enable compression
  compress: true,
  
  // Enable experimental features for better performance
  experimental: {
    optimizePackageImports: ['lucide-react', 'framer-motion'],
    // The stylesheet (about 27 KB compressed) goes inside the page's HTML instead of a separate
    // render-blocking request, so a phone on 4G paints the first page a round trip sooner
    // (Lighthouse mobile, median of 3, Dec 2026: shop 90 to 91, product 91 to 94, home 89 as
    // before). Pages reached inside the shop are unaffected.
    inlineCss: true,
  },
  
  // The old standalone policy pages were copies that drifted from /policies/* (the terms one
  // still spoke of gold-rate pricing). One version of each policy is published.
  async redirects() {
    return [
      { source: '/terms', destination: '/policies/terms', permanent: true },
      { source: '/privacy', destination: '/policies/privacy', permanent: true },
      { source: '/shipping', destination: '/policies/shipping', permanent: true },
    ];
  },

  // Add cache headers
  async headers() {
    return [
      { source: '/:path*', headers: SECURITY_HEADERS },
      {
        source: '/:all*(svg|jpg|jpeg|png|gif|ico|webp|avif)',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        source: '/api/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=300, s-maxage=300, stale-while-revalidate=600',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
