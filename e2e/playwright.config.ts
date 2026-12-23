import { defineConfig, devices } from '@playwright/test';

/**
 * The shop end to end: the real Next.js frontend and Express backend, started by global-setup.ts
 * against an in-memory MongoDB. Every spec runs on a phone (Pixel 7) and a desktop (1440x900).
 * No retries: a flaky test is fixed, not retried.
 */
export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.ts',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never' }], ['github']]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    // Smooth scrolling and CSS motion are off, as for a visitor who asks for reduced motion:
    // an element that is still scrolling into view cannot be clicked reliably
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [
    {
      name: 'phone',
      use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } },
    },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
});
