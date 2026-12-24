import localFont from 'next/font/local';

/**
 * The admin panel's face: Lato, Regular and Bold (SIL Open Font License 1.1; see fonts/README.md).
 * Declared here rather than in the root layout, so only admin pages carry it. The storefront ships
 * Lato Regular alone and synthesises its rare bold word; a data screen needs a real Bold for
 * headings, totals and table headers, so the admin has its own family with both weights (the
 * Regular file is the storefront's own, so a visitor who saw the shop already has it cached).
 */
export const latoAdmin = localFont({
  src: [
    { path: '../fonts/lato-400-latin.woff2', weight: '400', style: 'normal' },
    { path: '../fonts/lato-700-latin.woff2', weight: '700', style: 'normal' },
  ],
  display: 'swap',
  preload: false,
  fallback: ['system-ui', 'Segoe UI', 'Arial', 'sans-serif'],
});
