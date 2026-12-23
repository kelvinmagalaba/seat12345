import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  timeout: 240000,
  workers: 1,
  use: {
    baseURL: process.env.APP_URL || 'http://127.0.0.1:5173',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    screenshot: 'only-on-failure',
    launchOptions: {
      executablePath: process.env.CHROME_BIN || undefined,
      args: [
        '--enable-unsafe-swiftshader',
        '--no-sandbox',
        ...(process.env.CHROME_FLAGS ? JSON.parse(process.env.CHROME_FLAGS) : []),
      ],
    },
  },
})
