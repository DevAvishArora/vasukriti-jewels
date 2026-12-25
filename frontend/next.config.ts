import type { NextConfig } from "next";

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
