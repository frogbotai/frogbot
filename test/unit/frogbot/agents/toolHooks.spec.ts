import { describe, expect, it, vi } from 'vitest';

import type { AgentHooks } from '../../../../packages/frogbot/src/agents/toolHooks.js';
import {
  assertAgentHooks,
  bindToolInputs,
  HOOK_BLOCKED,
  HOOK_FAILED,
  inputForExecute,
  prepareToolCall,
  runToolCall,
  storedToolInputs,
} from '../../../../packages/frogbot/src/agents/toolHooks.js';
import {
  runAfterTurn,
  runBeforeTurn,
} from '../../../../packages/frogbot/src/chat/turn/turnHooks.js';
import type { ToolCtx } from '../../../../packages/frogbot/src/tools/types.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';

const req = { user: { id: 'user-1' } } as unknown as FrogBotRequest;
const base = { req, agent: { slug: 'support' }, chat: { id: 'chat-1' } };

function prepare(hooks: AgentHooks, input: unknown = { ticket: 'T-1' }) {
  const logger = { error: vi.fn() };

  return {
    logger,
    prepared: prepareToolCall({ hooks, base, tool: 'close_ticket', input, logger }),
  };
}

describe('assertAgentHooks', () => {
  it('accepts arrays of functions and throws on anything else', () => {
    expect(() => assertAgentHooks({ beforeToolCall: [vi.fn()] }, "Agent 'a'")).not.toThrow();
    expect(() => assertAgentHooks(undefined, "Agent 'a'")).not.toThrow();
    expect(() => assertAgentHooks({ beforeToolCall: ['nope'] }, "Agent 'a'")).toThrow(
      "[frogbot] Agent 'a' `hooks.beforeToolCall` must be an array of functions.",
    );
  });
});

describe('prepareToolCall', () => {
  it('gives each hook the input the one before returned, and undefined keeps it', async () => {
    const { prepared } = prepare({
      beforeToolCall: [
        ({ input }) => ({ ...(input as object), a: 1 }),
        () => undefined,
        ({ input, tool, chat }) => ({ ...(input as object), tool: tool.slug, chat: chat?.id }),
      ],
    });

    await expect(prepared).resolves.toEqual({
      input: { ticket: 'T-1', a: 1, tool: 'close_ticket', chat: 'chat-1' },
    });
  });

  it('blocks with the thrown message, skips the rest, and logs it', async () => {
    const after = vi.fn();
    const { prepared, logger } = prepare({
      beforeToolCall: [
        () => {
          throw new Error('Closed tickets stay open on Fridays.');
        },
        after,
      ],
    });

    await expect(prepared).resolves.toEqual({ blocked: 'Closed tickets stay open on Fridays.' });
    expect(after).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledOnce();
  });

  it('blocks with a generic reason when the error has no message', async () => {
    const { prepared } = prepare({
      beforeToolCall: [
        () => {
          throw new Error('  ');
        },
      ],
    });

    await expect(prepared).resolves.toEqual({ blocked: HOOK_BLOCKED });
  });

  it('gives hooks a frozen copy, so mutating the input blocks instead of changing it', async () => {
    const input = { ticket: 'T-1', tags: ['a'] };
    const { prepared } = prepare(
      {
        beforeToolCall: [
          ({ input: seen }) => {
            (seen as { tags: string[] }).tags.push('b');
          },
        ],
      },
      input,
    );

    await expect(prepared).resolves.toHaveProperty('blocked');
    expect(input.tags).toEqual(['a']);
  });
});

describe('inputForExecute', () => {
  const logger = { error: vi.fn() };
  const ctx = (): ToolCtx => ({
    req,
    agent: { slug: 'support', runId: 'r' },
    overrideAccess: false,
  });

  it('runs the prepared input without running the hooks again', async () => {
    const hook = vi.fn(() => ({ ticket: 'again' }));
    const run = ctx();

    bindToolInputs(run, new Map([['call-1', { ticket: 'T-2' }]]));

    await expect(
      inputForExecute({
        hooks: { beforeToolCall: [hook] },
        ctx: run,
        tool: 'close_ticket',
        toolCallId: 'call-1',
        input: { ticket: 'T-1' },
        logger,
      }),
    ).resolves.toEqual({ ticket: 'T-2' });
    expect(hook).not.toHaveBeenCalled();
  });

  it('runs the hooks when nothing was prepared, and throws the block', async () => {
    await expect(
      inputForExecute({
        hooks: { beforeToolCall: [({ input }) => ({ ...(input as object), checked: true })] },
        ctx: ctx(),
        tool: 'close_ticket',
        toolCallId: 'call-1',
        input: { ticket: 'T-1' },
        logger,
      }),
    ).resolves.toEqual({ ticket: 'T-1', checked: true });

    await expect(
      inputForExecute({
        hooks: {
          beforeToolCall: [
            () => {
              throw new Error('No.');
            },
          ],
        },
        ctx: ctx(),
        tool: 'close_ticket',
        toolCallId: 'call-1',
        input: {},
        logger,
      }),
    ).rejects.toThrow('No.');
  });
});

describe('storedToolInputs', () => {
  it('reads the input saved with each approval', () => {
    const inputs = storedToolInputs([
      {
        id: 'm1',
        role: 'assistant',
        parts: [
          {
            type: 'tool-close_ticket',
            toolCallId: 'call-1',
            state: 'approval-responded',
            input: { ticket: 't-1' },
            approval: { id: 'a1', approved: true, descriptor: { input: { ticket: 'T-1' } } },
          },
          {
            type: 'tool-note',
            toolCallId: 'call-2',
            state: 'output-available',
            input: {},
            output: 'ok',
          },
        ],
      },
    ] as never);

    expect([...inputs]).toEqual([['call-1', { ticket: 'T-1' }]]);
  });
});

describe('runToolCall', () => {
  const logger = { error: vi.fn() };
  const run = (hooks: AgentHooks, execute: () => unknown) =>
    runToolCall({ hooks, base, tool: 'close_ticket', input: { ticket: 'T-1' }, execute, logger });

  it('passes each hook the result the one before left', async () => {
    const seen: unknown[] = [];

    await expect(
      run(
        {
          afterToolCall: [
            ({ result }) => ({ result: `${String(result)}!` }),
            ({ result }) => {
              seen.push(result);
            },
          ],
        },
        () => 'Closed',
      ),
    ).resolves.toBe('Closed!');
    expect(seen).toEqual(['Closed!']);
  });

  it('shows hooks the error, which a hook can replace with a result', async () => {
    const failure = new Error('No such ticket');
    const seen: unknown[] = [];

    await expect(
      run(
        {
          afterToolCall: [
            ({ error, result }) => {
              seen.push({ error, result });
            },
          ],
        },
        () => {
          throw failure;
        },
      ),
    ).rejects.toBe(failure);
    expect(seen).toEqual([{ error: failure, result: undefined }]);

    await expect(
      run({ afterToolCall: [() => ({ result: 'Recovered' })] }, () => {
        throw failure;
      }),
    ).resolves.toBe('Recovered');
  });

  it('turns a throwing hook into an error that hides the result', async () => {
    const error = await run(
      {
        afterToolCall: [
          () => {
            throw new Error('redaction failed');
          },
        ],
      },
      () => 'secret',
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(HOOK_FAILED);
    expect(JSON.stringify(error)).not.toContain('secret');
    expect(logger.error).toHaveBeenCalled();
  });
});

describe('turn hooks', () => {
  const args = { ...base, chat: { id: 'chat-1' }, turnId: 'reply-1' };

  it('returns every non-empty beforeTurn context, in order', async () => {
    await expect(
      runBeforeTurn({
        hooks: {
          beforeTurn: [
            () => ({ context: 'Plan only.' }),
            () => undefined,
            () => ({ context: ' ' }),
            () => ({ context: 'Be brief.' }),
          ],
        },
        args,
      }),
    ).resolves.toEqual(['Plan only.', 'Be brief.']);
  });

  it('logs an afterTurn hook that throws and runs the next', async () => {
    const logger = { error: vi.fn() };
    const next = vi.fn();

    await runAfterTurn({
      hooks: {
        afterTurn: [
          () => {
            throw new Error('webhook down');
          },
          next,
        ],
      },
      args: { ...args, outcome: 'completed' },
      logger,
    });

    expect(logger.error).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ outcome: 'completed' }));
  });
});
