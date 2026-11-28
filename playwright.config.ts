import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4173/knihovnamyjsmepetrfiala/';

export default defineConfig({
  testDir: './tests',
  use: { baseURL, launchOptions: { executablePath: process.env.CHROMIUM_PATH } },
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: baseURL,
  },
});
