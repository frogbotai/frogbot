import { describe, expect, it, vi } from 'vitest';

import type { AgentHooks } from '../../../../packages/frogbot/src/agents/toolHooks.js';
import {
  decideToolCall,
  HOOK_DENIED,
  HOOK_FAILED,
  mergeAgentHooks,
  offeredSwitchMode,
  runToolCall,
  transformToolInput,
} from '../../../../packages/frogbot/src/agents/toolHooks.js';
import {
  runAfterTurn,
  runBeforeTurn,
} from '../../../../packages/frogbot/src/chat/turn/turnHooks.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';

const req = { user: { id: 'user-1' } } as unknown as FrogBotRequest;
const base = { req, agent: { slug: 'support' }, chat: { id: 'chat-1' } };

function decide(hooks: AgentHooks, input: unknown = { ticket: 'T-1' }) {
  const logger = { error: vi.fn() };

  return {
    logger,
    verdict: decideToolCall({ hooks, base, tool: 'close_ticket', input, logger }),
  };
}

describe('mergeAgentHooks', () => {
  it('puts the root hooks before the agent hooks and drops empty arrays', () => {
    const root = vi.fn();
    const agent = vi.fn();

    expect(
      mergeAgentHooks(
        { beforeToolCall: [root], afterToolCall: [] },
        { beforeToolCall: [agent] },
        "Agent 'a'",
      ),
    ).toEqual({ beforeToolCall: [root, agent] });
    expect(mergeAgentHooks(undefined, { afterTurn: [] }, "Agent 'a'")).toBeUndefined();
  });

  it('throws on a hook list that is not an array of functions', () => {
    expect(() =>
      mergeAgentHooks(undefined, { beforeToolCall: ['nope'] } as never, "Agent 'a'"),
    ).toThrow("[frogbot] Agent 'a' `hooks.beforeToolCall` must be an array of functions.");
  });
});

describe('transformToolInput', () => {
  it('chains each hook on the previous input, and undefined keeps it', async () => {
    const hooks: AgentHooks = {
      transformToolInput: [
        ({ input }) => ({ ...(input as object), a: 1 }),
        () => undefined,
        ({ input, tool, chat }) => ({ ...(input as object), tool: tool.slug, chat: chat?.id }),
      ],
    };

    await expect(
      transformToolInput({ hooks, base, tool: 'close_ticket', input: { ticket: 'T-1' } }),
    ).resolves.toEqual({ ticket: 'T-1', a: 1, tool: 'close_ticket', chat: 'chat-1' });
  });

  it('gives each hook a copy, so a mutation without a return changes nothing', async () => {
    const input = { ticket: 'T-1' };
    const hooks: AgentHooks = {
      transformToolInput: [
        ({ input: copy }) => {
          (copy as { ticket: string }).ticket = 'changed';
        },
      ],
    };

    await expect(transformToolInput({ hooks, base, tool: 't', input })).resolves.toEqual({
      ticket: 'T-1',
    });
  });
});

describe('decideToolCall', () => {
  it('lets deny win over an earlier ask, and stops at the deny', async () => {
    const after = vi.fn();
    const { verdict } = decide({
      beforeToolCall: [
        () => ({ decision: 'ask', reason: 'Check it' }),
        () => ({ decision: 'deny', reason: 'Closed tickets stay open on Fridays.' }),
        after,
      ],
    });

    await expect(verdict).resolves.toEqual({
      decision: 'deny',
      reason: 'Closed tickets stay open on Fridays.',
    });
    expect(after).not.toHaveBeenCalled();
  });

  it('runs every hook when none denies, and ask wins over allow either way round', async () => {
    const last = vi.fn();

    await expect(
      decide({ beforeToolCall: [() => ({ decision: 'ask' }), () => ({ decision: 'allow' }), last] })
        .verdict,
    ).resolves.toEqual({ decision: 'ask' });
    await expect(
      decide({ beforeToolCall: [() => ({ decision: 'allow' }), () => ({ decision: 'ask' })] })
        .verdict,
    ).resolves.toEqual({ decision: 'ask' });
    expect(last).toHaveBeenCalledOnce();
  });

  it("keys a grant by every asking hook's grantKey, and rejects one that isn't a string", async () => {
    await expect(
      decide({
        beforeToolCall: [
          () => ({ decision: 'allow', grantKey: 'allowed' }),
          () => ({ decision: 'ask', grantKey: 'only' }),
        ],
      }).verdict,
    ).resolves.toEqual({ decision: 'ask', grantKey: '["only"]' });

    await expect(
      decide({ beforeToolCall: [() => ({ decision: 'ask' }), () => ({ decision: 'ask' })] })
        .verdict,
    ).resolves.toEqual({ decision: 'ask' });

    await expect(
      decide({
        beforeToolCall: [
          () => ({ decision: 'ask' }),
          () => ({ decision: 'ask', grantKey: '/tmp/a' }),
        ],
      }).verdict,
    ).resolves.toEqual({ decision: 'ask', grantKey: '[null,"/tmp/a"]' });

    const { verdict, logger } = decide({
      beforeToolCall: [() => ({ decision: 'ask', grantKey: 7 }) as never],
    });

    await expect(verdict).resolves.toEqual({ decision: 'deny', reason: HOOK_DENIED });
    expect(logger.error).toHaveBeenCalledOnce();
  });

  it('offers the mode switch that every asking hook agrees on, and rejects an empty one', async () => {
    await expect(
      decide({
        beforeToolCall: [
          () => ({ decision: 'allow', switchMode: 'plan' }),
          () => ({ decision: 'ask', switchMode: 'build' }),
          () => ({ decision: 'ask' }),
        ],
      }).verdict,
    ).resolves.toEqual({ decision: 'ask', switchMode: 'build' });

    await expect(
      decide({
        beforeToolCall: [
          () => ({ decision: 'ask', switchMode: 'build' }),
          () => ({ decision: 'ask', switchMode: 'auto' }),
        ],
      }).verdict,
    ).resolves.toEqual({ decision: 'ask' });

    const { verdict, logger } = decide({
      beforeToolCall: [() => ({ decision: 'ask', switchMode: '' })],
    });

    await expect(verdict).resolves.toEqual({ decision: 'deny', reason: HOOK_DENIED });
    expect(logger.error).toHaveBeenCalledOnce();
  });

  it('offers a mode switch only when ai.chat.modes lists it, and logs a dropped one', () => {
    const modes = [{ value: 'plan' }, { value: 'build' }];
    const verdict = { decision: 'ask', switchMode: 'build' } as const;
    const logger = { error: vi.fn() };

    expect(offeredSwitchMode({ verdict, modes, tool: 'note', logger })).toBe('build');
    expect(
      offeredSwitchMode({
        verdict: { decision: 'allow', switchMode: 'build' },
        modes,
        tool: 'note',
        logger,
      }),
    ).toBeUndefined();
    expect(logger.error).not.toHaveBeenCalled();

    expect(
      offeredSwitchMode({
        verdict: { ...verdict, switchMode: 'nope' },
        modes,
        tool: 'note',
        logger,
      }),
    ).toBeUndefined();
    expect(offeredSwitchMode({ verdict, modes: undefined, tool: 'note', logger })).toBeUndefined();
    expect(logger.error).toHaveBeenCalledTimes(2);
  });

  it('leaves the call alone when every hook returns nothing', async () => {
    await expect(decide({ beforeToolCall: [() => undefined] }).verdict).resolves.toEqual({});
  });

  it('denies with a generic reason when a hook throws or returns junk, and logs it', async () => {
    const thrown = decide({
      beforeToolCall: [
        () => {
          throw new Error('policy service down');
        },
      ],
    });

    await expect(thrown.verdict).resolves.toEqual({ decision: 'deny', reason: HOOK_DENIED });
    expect(thrown.logger.error).toHaveBeenCalledOnce();

    const junk = decide({ beforeToolCall: [() => ({ decision: 'maybe' }) as never] });

    await expect(junk.verdict).resolves.toEqual({ decision: 'deny', reason: HOOK_DENIED });
    expect(junk.logger.error).toHaveBeenCalledOnce();
  });

  it('gives hooks a frozen copy of the input', async () => {
    const input = { ticket: 'T-1', tags: ['a'] };
    const { verdict } = decide(
      {
        beforeToolCall: [
          ({ input: seen }) => {
            (seen as { tags: string[] }).tags.push('b');
          },
        ],
      },
      input,
    );

    await expect(verdict).resolves.toEqual({ decision: 'deny', reason: HOOK_DENIED });
    expect(input.tags).toEqual(['a']);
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
