import type { ModelMessage } from 'ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';

const readRunFile = vi.hoisted(() => vi.fn());

vi.mock('../../../../packages/frogbot/src/uploads/readPointer.js', () => ({ readRunFile }));

const { loadToolFiles, toolFilePart, toolFilesToUser } =
  await import('../../../../packages/frogbot/src/uploads/toolFiles.js');

const { estimateModelMessages } =
  await import('../../../../packages/frogbot/src/chat/compaction/estimate.js');

const req = { frogbot: { logger: { debug: vi.fn() } } } as unknown as FrogBotRequest;

const PNG = Buffer.from('png bytes');

function toolMessage(...pointers: string[]): ModelMessage {
  return {
    role: 'tool',
    content: [
      {
        type: 'tool-result',
        toolCallId: 'call-1',
        toolName: 'figma_renderPreview',
        output: {
          type: 'content',
          value: [{ type: 'text', text: 'Rendered.' }, ...pointers.map(toolFilePart)],
        },
      },
    ],
  };
}

function outputOf(message: ModelMessage): unknown {
  return message.role === 'tool' && message.content[0].type === 'tool-result'
    ? message.content[0].output
    : undefined;
}

describe('loadToolFiles', () => {
  beforeEach(() => {
    readRunFile.mockReset();

    readRunFile.mockImplementation(({ pointer }: { pointer: { role: string; id: string } }) => {
      if (pointer.role === 'file' && pointer.id === '7') {
        return Promise.resolve({ data: PNG, mimeType: 'image/png', filename: 'frame.png' });
      }

      return Promise.reject(new Error(`File '${pointer.role}:${pointer.id}' not found.`));
    });
  });

  it("swaps a pointer for the file's bytes, read with the run's access", async () => {
    const [loaded] = await loadToolFiles({
      req,
      messages: [toolMessage('file:7')],
      overrideAccess: true,
      chatId: 'chat-1',
    });

    expect(outputOf(loaded)).toEqual({
      type: 'content',
      value: [
        { type: 'text', text: 'Rendered.' },
        {
          type: 'file-data',
          data: PNG.toString('base64'),
          mediaType: 'image/png',
          filename: 'frame.png',
        },
      ],
    });
    expect(readRunFile).toHaveBeenCalledWith(
      expect.objectContaining({
        req,
        pointer: { role: 'file', id: '7' },
        overrideAccess: true,
        chatId: 'chat-1',
      }),
    );
  });

  it('names a file that no longer loads in a line', async () => {
    const [loaded] = await loadToolFiles({ req, messages: [toolMessage('file:404')] });

    expect(outputOf(loaded)).toEqual({
      type: 'content',
      value: [
        { type: 'text', text: 'Rendered.' },
        { type: 'text', text: "[Can't read file:404: the file couldn't be loaded]" },
      ],
    });
    expect(readRunFile).toHaveBeenCalledWith(expect.objectContaining({ overrideAccess: false }));
  });

  it('reads each pointer once per cache, however many steps send it', async () => {
    const cache = new Map();

    await loadToolFiles({ req, messages: [toolMessage('file:7')], cache });
    await loadToolFiles({ req, messages: [toolMessage('file:7'), toolMessage('file:7')], cache });

    expect(readRunFile).toHaveBeenCalledTimes(1);
  });

  it('returns messages without a tool file as they are', async () => {
    const messages: ModelMessage[] = [{ role: 'user', content: 'Hi' }, toolMessage()];
    const loaded = await loadToolFiles({ req, messages });

    expect(loaded[0]).toBe(messages[0]);
    expect(loaded[1]).toBe(messages[1]);
    expect(readRunFile).not.toHaveBeenCalled();
  });
});

describe('toolFilesToUser', () => {
  it('moves the files into a user message right after the tool message', async () => {
    const [loaded] = await loadToolFiles({ req, messages: [toolMessage('file:7')] });
    const next: ModelMessage = { role: 'assistant', content: 'A frame.' };

    expect(toolFilesToUser({ messages: [loaded, next], provider: 'openai.chat' })).toEqual([
      {
        role: 'tool',
        content: [
          expect.objectContaining({
            output: { type: 'content', value: [{ type: 'text', text: 'Rendered.' }] },
          }),
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'The files from the tool results above:' },
          {
            type: 'file',
            data: PNG.toString('base64'),
            mediaType: 'image/png',
            filename: 'frame.png',
          },
        ],
      },
      next,
    ]);
  });

  it('answers every tool call of a step before the user message, as after an approval', async () => {
    const calls: ModelMessage = {
      role: 'assistant',
      content: [
        { type: 'tool-call', toolCallId: 'call-1', toolName: 'figma_renderPreview', input: {} },
        { type: 'tool-call', toolCallId: 'call-2', toolName: 'gated', input: {} },
      ],
    };

    const gated: ModelMessage = {
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'call-2',
          toolName: 'gated',
          output: { type: 'text', value: 'ok' },
        },
      ],
    };

    const loaded = await loadToolFiles({ req, messages: [calls, toolMessage('file:7'), gated] });

    expect(
      toolFilesToUser({ messages: loaded, provider: 'openai.chat' }).map(({ role }) => role),
    ).toEqual(['assistant', 'tool', 'tool', 'user']);
  });

  it.each([
    'openai.responses',
    'anthropic.messages',
    'amazon-bedrock',
    'google.generative-ai',
    'google.vertex.chat',
  ])('keeps the files in the tool result for %s, which carries them', async (provider) => {
    const messages = await loadToolFiles({ req, messages: [toolMessage('file:7')] });

    expect(toolFilesToUser({ messages, provider })).toBe(messages);
  });

  it('leaves messages without a file alone', () => {
    const messages: ModelMessage[] = [toolMessage()];

    expect(toolFilesToUser({ messages, provider: 'openai.chat' })).toBe(messages);
  });
});

describe('the compaction estimate of a loaded tool file', () => {
  it('counts a picture as an image, not as its base64', async () => {
    readRunFile.mockResolvedValueOnce({
      data: Buffer.alloc(1024 * 1024, 1),
      mimeType: 'image/png',
      filename: 'frame.png',
    });

    const loaded = await loadToolFiles({ req, messages: [toolMessage('file:big')] });

    expect(estimateModelMessages(loaded)).toBeLessThan(10_000);
  });
});
