import type { UIMessage } from 'ai';
import { convertToModelMessages } from 'ai';
import { describe, expect, it } from 'vitest';

import {
  INTERRUPTED_TOOL_ERROR,
  repairInterruptedParts,
} from '../../../../packages/frogbot/src/chat/turn/messages.js';
import { validateChatMessages } from '../../../../packages/frogbot/src/chat/validateMessages.js';

const running = {
  type: 'tool-bash',
  toolCallId: 'call-1',
  state: 'input-available',
  input: { command: 'sleep 60' },
} as UIMessage['parts'][number];

describe('repairInterruptedParts', () => {
  it('settles a cut-off call as an output-error marked interrupted', () => {
    expect(repairInterruptedParts([{ type: 'step-start' }, running])).toEqual([
      { type: 'step-start' },
      {
        ...running,
        state: 'output-error',
        errorText: INTERRUPTED_TOOL_ERROR,
        toolMetadata: { interrupted: true },
      },
    ]);
  });

  it("keeps the tool's own metadata and leaves finished and provider-run calls alone", () => {
    const withMetadata = { ...running, toolMetadata: { source: 'mcp' } } as typeof running;
    const providerRun = { ...running, toolCallId: 'call-2', providerExecuted: true };
    const finished = { ...running, toolCallId: 'call-3', state: 'output-available', output: 'ok' };

    const [repaired, ...rest] = repairInterruptedParts([
      withMetadata,
      providerRun,
      finished,
    ] as UIMessage['parts']);

    expect(repaired).toMatchObject({ toolMetadata: { source: 'mcp', interrupted: true } });
    expect(rest).toEqual([providerRun, finished]);
  });

  it('keeps the marker through a reload and tells the model only that the call did not finish', async () => {
    const stored: UIMessage[] = [
      { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Run it' }] },
      { id: 'a1', role: 'assistant', parts: repairInterruptedParts([running]) },
    ];

    const [, reloaded] = await validateChatMessages(stored);

    expect(reloaded.parts[0]).toMatchObject({
      state: 'output-error',
      toolMetadata: { interrupted: true },
    });

    const model = await convertToModelMessages([stored[0], reloaded]);

    expect(model.at(-1)).toEqual({
      role: 'tool',
      content: [
        expect.objectContaining({
          type: 'tool-result',
          toolCallId: 'call-1',
          output: { type: 'error-text', value: INTERRUPTED_TOOL_ERROR },
        }),
      ],
    });
    expect(JSON.stringify(model)).not.toContain('interrupted":true');
  });
});
