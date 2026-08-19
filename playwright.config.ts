import { defineConfig } from '@playwright/test';

const headed = process.env.PLAYWRIGHT_HEADED === 'true';

export default defineConfig({
  testDir: './tests',
  timeout: 120_000,
  expect: { timeout: 45_000 },
  use: {
    baseURL: 'http://localhost:3000',
    browserName: 'chromium',
    headless: !headed,
    permissions: ['microphone'],
    launchOptions: {
      args: ['--autoplay-policy=no-user-gesture-required'],
    },
  },
});
