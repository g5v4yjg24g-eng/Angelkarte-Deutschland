import { defineConfig, devices } from '@playwright/test';

// E2E gegen den Produktionsbuild (inkl. Service Worker). Chromium ist in der Umgebung vorinstalliert.
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  // Software-WebGL mehrerer paralleler Browser ist langsam: Zustände bekommen 10 s statt 5 s
  expect: { timeout: 10_000 },
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    // WebGL für MapLibre in Headless-Chromium (Software-Rendering)
    // und künstliche Kamera für die Kamera-Tests (Erlaubnis automatisch, Testbild statt Kamera)
    launchOptions: {
      args: [
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
      ],
    },
  },
  webServer: {
    command: 'pnpm build && pnpm preview',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
  projects: [
    { name: 'mobil', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
  ],
});
