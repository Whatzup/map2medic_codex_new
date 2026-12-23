import {defineConfig} from '@playwright/test';
export default defineConfig({
  testDir: '.',
  use: {headless: true, ...(process.env.M2M_BROWSER_CHANNEL ? {channel: process.env.M2M_BROWSER_CHANNEL} : {})},
});
