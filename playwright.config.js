// Playwright: App-Tests gegen den lokalen Testserver, iPhone-Viewport, System-Edge (kein Browser-Download).
// Supabase ist in jedem Test die Fake-Supabase (tests/fake-supabase.mjs). Service Worker sind blockiert,
// außer ein Test schaltet sie gezielt ein (eigener Context mit serviceWorkers: 'allow').
import { defineConfig } from '@playwright/test';

const PORT = 8793;

export default defineConfig({
  testDir: './tests/app',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: true,
  workers: 4,
  retries: 0, // Flake-Check übernimmt `npm run gate` (3× hintereinander)
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}/samuel-dashboard/`,
    channel: 'msedge',
    headless: true,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    serviceWorkers: 'block',
    reducedMotion: 'reduce', // Übergänge aus: Tests prüfen Verhalten, nicht Bewegung (die prüft das Visual Review)
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `node tests/serve.mjs ${PORT}`,
    url: `http://127.0.0.1:${PORT}/samuel-dashboard/`,
    reuseExistingServer: true,
    timeout: 15_000,
  },
});
