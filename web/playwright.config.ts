import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const configDir = path.dirname(fileURLToPath(import.meta.url));

const inheritedEnv = Object.fromEntries(
  Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)
);

const serverBin =
  process.env.LUXXIMA_SERVER_BIN ||
  path.join(process.env.LOCALAPPDATA || path.resolve(configDir, '..'), 'luxxima-cargo-target', 'release', 'luxxima-server.exe');

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  outputDir: '../.playwright-artifacts',
  use: {
    baseURL: 'http://127.0.0.1:5100',
    channel: 'msedge',
    viewport: { width: 1440, height: 900 },
    colorScheme: 'dark',
    locale: 'ru-RU',
    trace: 'retain-on-failure'
  },
  webServer: {
    command: `"${serverBin}"`,
    url: 'http://127.0.0.1:5100/api/health',
    timeout: 120_000,
    reuseExistingServer: false,
    env: {
      ...inheritedEnv,
      VKMUSIC_APP_TOKEN: 'e2e-token',
      VKMUSIC_DATA_DIR: path.resolve(configDir, '../.e2e-data'),
      LUXXIMA_WEB_ROOT: path.resolve(configDir, '../wwwroot'),
      LUXXIMA_URLS: 'http://127.0.0.1:5100'
    }
  }
});
