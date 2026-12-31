import { defineConfig } from '@playwright/test';

// End-to-end tests of the built app (S1-11): `npm run e2e`, or `npm run e2e:offline` inside a
// namespace without network. Both need the build, the engine and the fixture APK (app/README.md).
export default defineConfig({
  testDir: '.',
  testIgnore: [
    '**/bench/**',
    '**/guide/**',
    // A control that must fail the offline run: only when asked for.
    ...(process.env.FORJA_E2E_CONTROL ? [] : ['**/controls/**']),
  ],
  outputDir: 'out/results',
  globalSetup: './global-setup.ts',
  // One app at a time: each takes the screen's focus and, offline, the same two ports.
  workers: 1,
  // A flaky test is a bug.
  retries: 0,
  forbidOnly: !!process.env.CI,
  // On a pull request Playwright would run `git fetch` for its report, which is a connection.
  captureGitInfo: { commit: false, diff: false },
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: [['list'], ['html', { outputFolder: 'out/report', open: 'never' }]],
});
