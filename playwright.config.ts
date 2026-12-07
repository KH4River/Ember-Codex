import { defineConfig } from '@playwright/test';

/** Electron is launched by the spec, not by Playwright's browser projects. The
 *  web server is the built renderer, which the unpackaged app loads from the
 *  fixed dev URL. One worker keeps one Electron process and one user-data dir
 *  in play at a time. */
export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { trace: 'retain-on-failure' },
  webServer: {
    command: 'node e2e/static-server.mjs',
    url: 'http://localhost:4200/',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
