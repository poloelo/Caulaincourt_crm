import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

const PORT_API = 4310;
const PORT_WEB = 5310;
const DB_FILE = path.join(os.tmpdir(), 'caulaincourt-e2e.sqlite');

export default defineConfig({
  testDir: './tests',
  // Les parcours partagent une base : on les joue l'un après l'autre.
  workers: 1,
  timeout: 30_000,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT_WEB}`,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    // Navigateur préinstallé si présent (environnements sans téléchargement).
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
  },
  webServer: [
    {
      command: 'node ../e2e/preparer-base.mjs && node src/index.js',
      cwd: '../backend',
      port: PORT_API,
      env: {
        DB_FILE, PORT: String(PORT_API), SEED_DEMO: 'true', SEED_PASSWORD: 'caulaincourt',
        SAUVEGARDE_ACTIVE: 'false', NODE_ENV: 'test',
      },
      reuseExistingServer: false,
    },
    {
      command: `npx vite --port ${PORT_WEB} --strictPort`,
      cwd: '../frontend',
      port: PORT_WEB,
      env: { VITE_API_TARGET: `http://localhost:${PORT_API}` },
      reuseExistingServer: false,
    },
  ],
});
