import { Forbidden } from 'payload';

import { isFrogBotError } from '../errors/isFrogBotError.js';
import type { FrogBotRequest } from '../types/request.js';
import { mayAccessMemory, type MemoryOperationKind } from './access.js';
import { requireAdapter } from './run.js';
import { memoryScopeWords, resolveMemoryScope } from './scopes.js';
import type { MemoryCallArgs, MemoryResolvedScope, MemorySearchHit } from './types.js';

const ownRun = Symbol('memory agent run');

/** What a memory call from an agent run needs: who runs it, the agent and the chat. */
export type MemoryRunSource = {
  req: FrogBotRequest;
  agent: { slug: string; chatId?: number | string; [ownRun]?: string };
  /** Whether a caller outside an agent run, such as MCP, skips `memory.access`. Defaults to `true`. */
  overrideAccess?: boolean;
};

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
  /** Searches each scope, every readable one by default, and returns the hits best first. `limit` is per scope. */
  search: (args: {
    query: string;
    limit: number;
    scopes?: readonly string[];
  }) => Promise<MemorySearchHit[]>;
};

const runs = new WeakMap<FrogBotRequest, Map<string, Promise<MemoryRun>>>();

/** Marks `agent` as a `memory: true` agent's own run: its memory calls check only the `memory.access` rules the app defined. A copy of `agent`, such as the one each tool call gets, keeps the mark; a copy with another slug loses it. */
export function markMemoryAgentRun<T extends MemoryRunSource['agent']>(agent: T): T {
  return { ...agent, [ownRun]: agent.slug };
}

function isOwnRun(agent: MemoryRunSource['agent']): boolean {
  return agent[ownRun] !== undefined && agent[ownRun] === agent.slug;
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
  const memory = requireAdapter(req.frogbot);
  const own = isOwnRun(source.agent);
  const chat = await loadChat(source);
  const agent = own ? { slug: source.agent.slug } : undefined;
  const overrideAccess = own || source.overrideAccess !== false;
  const unchecked = (kind: MemoryOperationKind) => (own ? !memory.access?.[kind] : overrideAccess);

  const mayAccess = (kind: MemoryOperationKind, { scope, scopeId }: MemoryResolvedScope) =>
    mayAccessMemory({
      access: memory.access,
      kind,
      req,
      scope,
      scopeId,
      ...(agent ? { agent: agent.slug } : {}),
    });

  let resolved: Promise<MemoryResolvedScope[]> | undefined;

  const resolveAll = async (): Promise<MemoryResolvedScope[]> => {
    const results = await Promise.all(
      memoryScopeWords(memory).map(async (scope) => {
        try {
          const scopeId = await resolveMemoryScope({ options: memory, scope, req, agent, chat });

          if (!unchecked('read') && !(await mayAccess('read', { scope, scopeId }))) {
            return undefined;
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
    if (scope === 'me' || unchecked(kind)) return true;

    const scopeId = await resolveMemoryScope({ options: memory, scope, req, agent, chat });

    return mayAccess(kind, { scope, scopeId });
  };

  const callArgs: MemoryRun['callArgs'] = {
    req,
    ...(agent ? { agent: agent.slug } : {}),
    ...(chat ? { chat } : {}),
    overrideAccess,
  };

  const available = async () => (await (resolved ??= resolveAll())).map(({ scope }) => scope);

  return {
    callArgs,
    available,
    resolved: () => (resolved ??= resolveAll()),
    defaultScope: () => (req.user ? 'me' : 'agent'),
    mayRead: (scope) => allows('read', scope),
    mayWrite: (scope) => allows('write', scope),
    search: async ({ query, limit, scopes }) => {
      const hits = await Promise.all(
        (scopes ?? (await available())).map((scope) =>
          req.frogbot.memory.search({ ...callArgs, scope, query, limit }),
        ),
      );

      return hits.flat().sort((a, b) => b.score - a.score);
    },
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
    isOwnRun(source.agent),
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
