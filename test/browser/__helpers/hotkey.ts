import type { Page } from '@playwright/test';

/**
 * Presses a Payload hotkey such as Cmd/Ctrl+S. Payload's `useHotkey` wants Cmd when the user agent
 * says "Mac OS X" and Ctrl otherwise, while Playwright's `ControlOrMeta` follows the machine running
 * the test. The Desktop Chrome and Firefox devices report Windows, so on a Mac `ControlOrMeta` sends
 * Cmd to a page that waits for Ctrl. Pick the key the page expects instead.
 */
export async function pressPayloadHotkey(page: Page, key: string): Promise<void> {
  const mac = await page.evaluate(() => navigator.userAgent.includes('Mac OS X'));

  await page.keyboard.press(`${mac ? 'Meta' : 'Control'}+${key}`);
}
