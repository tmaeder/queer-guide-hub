import base from './playwright.config';
const output = process.env.E2E_DEDUP_OUTPUT_DIR || 'test-results/duplicate-prevention';
export default {
  ...base,
  testMatch: /duplicate-prevention-live\.spec\.ts$/,
  timeout: 60000,
  retries: 0,
  workers: 1,
  outputDir: `${output}/browser`,
  use: { ...base.use, trace: 'off' as const },
  projects: [
    {
      name: 'chromium',
      use: {
        ...base.projects?.find((project) => project.name === 'chromium')?.use,
        ...(process.env.E2E_CHROME_CHANNEL ? { channel: process.env.E2E_CHROME_CHANNEL } : {}),
      },
      dependencies: [],
    },
  ],
};
