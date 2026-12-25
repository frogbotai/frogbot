import { Forbidden } from 'payload';

import { isFrogBotError } from '../errors/FrogBotError.js';
import type { FrogBotRequest } from '../types/request.js';
import { checkMemoryAccess, type MemoryOperationKind } from './access.js';
import { memoryScopeWords, resolveMemoryScope } from './scopes.js';
import type { MemoryCallArgs } from './types.js';

const ownRun = Symbol('memory agent run');

/** What a memory call from an agent run needs: who runs it, the agent and the chat. */
export type MemoryRunSource = {
  req: FrogBotRequest;
  agent: { slug: string; chatId?: number | string; [ownRun]?: true };
  /** Whether a caller outside an agent run, such as MCP, skips `memory.access`. Defaults to `true`. */
  overrideAccess?: boolean;
};

export type MemoryResolvedScope = { scope: string; scopeId: string };

/** Memory calls for one agent run. Scope words resolve from the host, never from the model. */
export type MemoryRun = {
  /** Spread into `frogbot.memory.*`. Runs of a `memory: true` agent check `memory.access` through `available`, `mayRead` and `mayWrite`; other callers keep theirs. */
  callArgs: Omit<MemoryCallArgs, 'scope'>;
  /** The scope words this run can read, built-in words first, then custom words in declaration order. */
  available: () => Promise<string[]>;
  /** Each available word with its scope ID, in the same order. */
  resolved: () => Promise<MemoryResolvedScope[]>;
  /** `me` for a signed-in person, otherwise `agent`. */
  defaultScope: () => string;
  /** Whether `memory.access.read` lets the person read a shared scope. Agent runs check only a rule the app set; other callers check it unless they override access, and a shared scope without a rule is refused. */
  mayRead: (scope: string) => Promise<boolean>;
  /** Whether `memory.access.write` lets the person change a shared scope, checked the same way as `mayRead`. */
  mayWrite: (scope: string) => Promise<boolean>;
};

const runs = new WeakMap<FrogBotRequest, Map<string, Promise<MemoryRun>>>();

/** Marks `agent` as a `memory: true` agent's own run: its memory calls check only the `memory.access` rules the app defined. A copy of `agent`, such as the one each tool call gets, keeps the mark. */
export function markMemoryAgentRun<T extends MemoryRunSource['agent']>(agent: T): T {
  return { ...agent, [ownRun]: true };
}

async function loadChat({
  agent,
  req,
}: MemoryRunSource): Promise<Record<string, unknown> | undefined> {
  const { frogbot } = req;
  const chat = frogbot.config.chat;

  if (agent.chatId === undefined || !chat.enabled || !frogbot.config.memory?.scopes) {
    return undefined;
  }

  return frogbot.findByID({
    collection: chat.chatsSlug,
    id: agent.chatId,
    depth: 0,
    req,
    overrideAccess: true,
  });
}

async function createRun(source: MemoryRunSource): Promise<MemoryRun> {
  const { req } = source;
  const memory = req.frogbot.config.memory;

  if (!memory) {
    throw new Error(
      '[frogbot] Memory is not configured. Set `memory: databaseMemory()` in your FrogBot config.',
    );
  }

  const own = source.agent[ownRun] === true;
  const chat = await loadChat(source);
  const agent = own ? { slug: source.agent.slug } : undefined;
  const overrideAccess = own || source.overrideAccess !== false;
  const checkRead = own ? memory.access?.read !== undefined : !overrideAccess;

  let resolved: Promise<MemoryResolvedScope[]> | undefined;

  const resolveAll = async (): Promise<MemoryResolvedScope[]> => {
    const results = await Promise.all(
      memoryScopeWords(memory).map(async (scope) => {
        try {
          const scopeId = await resolveMemoryScope({ options: memory, scope, req, agent, chat });

          if (checkRead && scope !== 'me') {
            await checkMemoryAccess({
              adapter: memory,
              ...(agent ? { agent: agent.slug } : {}),
              kind: 'read',
              target: { req, namespace: memory.namespace ?? '', scope, scopeId },
            });
          }

          return { scope, scopeId };
        } catch (error) {
          if (isMemoryError(error) || error instanceof Forbidden) return undefined;

          throw error;
        }
      }),
    );

    return results.filter((entry) => entry !== undefined);
  };

  const allows = async (kind: MemoryOperationKind, scope: string): Promise<boolean> => {
    if (scope === 'me') return true;

    const rule = memory.access?.[kind];

    if (own ? !rule : overrideAccess) return true;

    if (!rule) return false;

    const scopeId = await resolveMemoryScope({ options: memory, scope, req, agent, chat });

    return (await rule({ req, scope, scopeId, ...(agent ? { agent: agent.slug } : {}) })) === true;
  };

  return {
    callArgs: {
      req,
      ...(agent ? { agent: agent.slug } : {}),
      ...(chat ? { chat } : {}),
      overrideAccess,
    },
    resolved: () => (resolved ??= resolveAll()),
    available: async () => (await (resolved ??= resolveAll())).map(({ scope }) => scope),
    defaultScope: () => (req.user ? 'me' : 'agent'),
    mayRead: (scope) => allows('read', scope),
    mayWrite: (scope) => allows('write', scope),
  };
}

/** The memory context of one run, built once per request and agent. */
export function memoryRun(source: MemoryRunSource): Promise<MemoryRun> {
  let byAgent = runs.get(source.req);

  if (!byAgent) {
    byAgent = new Map();
    runs.set(source.req, byAgent);
  }

  const key = [
    source.agent.slug,
    source.agent.chatId ?? '',
    source.overrideAccess !== false,
    source.agent[ownRun] === true,
  ].join('\u0000');

  let run = byAgent.get(key);

  if (!run) {
    run = createRun(source);
    byAgent.set(key, run);
    run.catch(() => byAgent.delete(key));
  }

  return run;
}

function isMemoryError(error: unknown): boolean {
  return isFrogBotError(error) && error.code.startsWith('memory.');
}
