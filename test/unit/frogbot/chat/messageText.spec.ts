import { describe, expect, it } from 'vitest';

import { messageText } from '../../../../packages/frogbot/src/chat/messageText.js';

describe('messageText', () => {
  it('joins the text parts of user and assistant messages', () => {
    expect(
      messageText({
        role: 'assistant',
        parts: [
          { type: 'step-start' },
          { type: 'text', text: 'Acme pays net 30.' },
          { type: 'reasoning', text: 'Thinking about Acme.' },
          { type: 'tool-lookup', input: { topic: 'secret' }, output: 'hidden' },
          { type: 'text', text: 'Anything else?' },
        ],
      }),
    ).toBe('Acme pays net 30.\nAnything else?');

    expect(messageText({ role: 'user', parts: [{ type: 'text', text: 'Hello' }] })).toBe('Hello');
  });

  it('is empty for system messages, files and compaction parts', () => {
    expect(messageText({ role: 'system', parts: [{ type: 'text', text: 'Rules.' }] })).toBe('');
    expect(
      messageText({
        role: 'assistant',
        parts: [
          { type: 'data-compaction', id: 'c1', data: { status: 'completed', summary: 'Sum.' } },
          { type: 'file', url: 'https://example.com/a.png', mediaType: 'image/png' },
        ],
      }),
    ).toBe('');
    expect(messageText({ role: 'user', parts: undefined })).toBe('');
  });
});
