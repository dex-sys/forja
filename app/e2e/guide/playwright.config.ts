import { defineConfig } from '@playwright/test';

// The walk of docs/guia.md on a public APK, and its screenshots: `npm run guide`. Apart from the
// tests, which ignore this folder; CI does not run it, as it needs that APK.
export default defineConfig({
  testDir: '.',
  outputDir: '../out/guide-results',
  workers: 1,
  retries: 0,
  // On a pull request Playwright would run `git fetch` for its report, which is a connection.
  captureGitInfo: { commit: false, diff: false },
  timeout: 5 * 60_000,
  expect: { timeout: 20_000 },
  reporter: [['list']],
});
