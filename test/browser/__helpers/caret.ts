import type { Locator } from '@playwright/test';

/**
 * Moves the caret to the end of a focused text field or rich-text editor with the keys the host's
 * browser binds to it. Chromium maps editing keys by the machine running it, not by the page's user
 * agent: on macOS End does nothing in a field and Cmd+Down goes to the end; elsewhere it is Ctrl+End.
 */
export async function caretToEnd(target: Locator): Promise<void> {
  await target.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End');
}
