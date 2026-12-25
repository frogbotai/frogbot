import { afterEach, describe, expect, it, vi } from 'vitest';

import { copyMarkdown } from '../../../../packages/ui/src/chat/copy-markdown';

const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, 'execCommand');
  if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
  else Reflect.deleteProperty(navigator, 'clipboard');
});

describe('copyMarkdown', () => {
  it('resolves false and leaves no textarea when every copy path fails', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });

    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: () => {
        throw new Error('SecurityError');
      },
    });

    await expect(copyMarkdown('plain')).resolves.toBe(false);
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('copies the markdown as plain text when the formatted copy is refused', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);

    vi.stubGlobal('ClipboardItem', class {});

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { write: vi.fn().mockRejectedValue(new Error('denied')), writeText },
    });

    await expect(copyMarkdown('**bold**')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('**bold**');
  });
});
