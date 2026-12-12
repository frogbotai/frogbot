import { expect, test } from '@playwright/test';

test.use({
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
  permissions: ['microphone'],
});

test('pcmChunks streams 16 kHz PCM from the bundled worklet and ends when the mic stops', async ({
  page,
}) => {
  await page.goto('/pcm-chunks');
  await page.getByRole('button', { name: 'Record' }).click();

  const output = page.locator('output');

  await expect(output).not.toBeEmpty({ timeout: 15_000 });

  const result: { sizes?: number[]; peak?: number; error?: string } = JSON.parse(
    await output.innerText(),
  );

  expect(result.error).toBeUndefined();

  const sizes = result.sizes ?? [];

  expect(sizes.slice(0, -1).every((size) => size === 3200)).toBe(true);
  expect(sizes.length).toBeGreaterThan(1);
  expect(sizes.length).toBeLessThanOrEqual(32);
  expect(sizes.every((size) => size > 0 && size <= 3200 && size % 2 === 0)).toBe(true);
  expect(result.peak).toBeGreaterThan(1000);
});
