import { defineConfig } from '@playwright/test';

// The app benchmark (RNF-01, 02, 03, 07; docs/rendimiento.md): `npm run bench`. Apart from the
// tests, which ignore this folder; CI does not run it.
export default defineConfig({
  testDir: '.',
  outputDir: '../out/bench-results',
  workers: 1,
  retries: 0,
  captureGitInfo: { commit: false, diff: false },
  // A large APK takes its time; each one is a test of its own.
  timeout: 30 * 60_000,
  expect: { timeout: 120_000 },
  reporter: [['list']],
});
