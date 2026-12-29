import type { ModelMessage } from 'ai';

import type { TurnActor } from '../chat/turn/types.js';
import type { CollectionConfig, DocID } from '../collections/config/types.js';
import type { DatabaseAdapter } from '../database/types.js';
import type { FrogBot } from '../frogbot.js';
import type { ToolApprovalOption } from '../tools/approval.js';
import type { FrogBotRequest } from '../types/request.js';
import type { MemoryToolSlug } from './tools.js';

/** A saved memory. `scope` is the scope word it was saved under. */
export type Memory = {
  id: string;
  scope: string;
  key?: string;
  text: string;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
};

/** One `search` result. A higher `score` is a better match. */
export type MemorySearchHit = { memory: Memory; score: number };

/** One page of `list`. */
export type MemoryList = { docs: Memory[]; hasNextPage: boolean };

/** What a scope function receives. */
export type MemoryScopeArgs = {
  req: FrogBotRequest;
  agent?: { slug: string };
  chat?: Record<string, unknown>;
};

/** Resolves a scope word to the value that tells one scope from another, or `undefined` when the request has none. */
export type MemoryScope = (
  args: MemoryScopeArgs,
) => number | string | null | undefined | Promise<number | string | null | undefined>;

/** What a memory access function receives. */
export type MemoryAccessArgs = {
  req: FrogBotRequest;
  scope: string;
  scopeId: string;
  /** The agent slug, when an agent's own run or a call that names `agent` makes the call. */
  agent?: string;
};

/** Who may read and write the shared scopes (`agent`, `team` and custom words) when access is checked. */
export type MemoryAccess = {
  read?: (args: MemoryAccessArgs) => boolean | Promise<boolean>;
  write?: (args: MemoryAccessArgs) => boolean | Promise<boolean>;
};

/** Options every memory adapter factory accepts. Core reads them; the adapter carries them back. */
export type MemoryOptions = {
  /** Part of every memory's key, so two apps with the same agents keep their memories apart. Defaults to `''`. */
  namespace?: string;
  /** Custom scope words, or a replacement for `team`. */
  scopes?: Record<string, MemoryScope>;
  access?: MemoryAccess;
  /** Changes whether a memory tool asks first, for every agent. Defaults: `memory_forget` asks, the others run. */
  tools?: Partial<Record<MemoryToolSlug, { approval?: ToolApprovalOption }>>;
};

/** A scope word and the scope it resolved to for this run. */
export type MemoryResolvedScope = { scope: string; scopeId: string };

/** The resolved scope core hands every adapter method. */
export type MemoryTarget = {
  req: FrogBotRequest;
  namespace: string;
  /** The scope word, such as `me` or `client`. */
  scope: string;
  /** The resolved scope, such as `me:users:42`. Adapters key memories by `namespace` and `scopeId`. */
  scopeId: string;
};

export type MemorySaveArgs = MemoryTarget & { text: string; key?: string; pinned?: boolean };

export type MemorySearchArgs = MemoryTarget & { query: string; limit: number };

export type MemoryListArgs = MemoryTarget & { pinned?: boolean; limit: number; page: number };

export type MemoryGetArgs = MemoryTarget & { id: string };

export type MemoryUpdateArgs = MemoryTarget & {
  id: string;
  text?: string;
  key?: string | null;
  pinned?: boolean;
};

export type MemoryForgetArgs = MemoryTarget & { id?: string };

/** One change carried by `sync`. */
export type MemoryChange =
  | { type: 'save'; namespace: string; scopeId: string; memory: Memory }
  | { type: 'forget'; namespace: string; scopeId: string; id?: string };

/** A push and pull pair an adapter may carry for syncing elsewhere. Core stores it and adds no behavior. */
export type MemorySync = {
  push: (changes: MemoryChange[]) => Promise<void>;
  pull: (cursor: string | null) => Promise<{ changes: MemoryChange[]; cursor: string | null }>;
};

export type MemoryAfterTurnArgs = {
  req: FrogBotRequest;
  namespace: string;
  scopes: MemoryResolvedScope[];
  messages: readonly ModelMessage[];
};

/** One turn of the messages about to be summarized: who wrote its user message, and the turn's messages. */
export type MemoryCompactionTurn = {
  author: TurnActor | null;
  /** Whether this turn's author is the person `scopes` belong to. Save only these turns to `me`. */
  own: boolean;
  messages: ModelMessage[];
};

export type MemoryBeforeCompactionArgs = MemoryAfterTurnArgs & {
  /** The chat being compacted. */
  chatId: DocID;
  /**
   * `messages` split by turn, each with its author. A channel thread holds several people's turns, while `scopes` are
   * those of the person whose run started the compaction, so save a turn only to a scope its author owns.
   */
  turns: MemoryCompactionTurn[];
  /** Aborted when the compaction is cancelled. */
  abortSignal?: AbortSignal;
};

export type MemoryContextArgs = {
  req: FrogBotRequest;
  namespace: string;
  /** Every scope the person in the chat may read. */
  scopes: MemoryResolvedScope[];
  /** The agent's slug. */
  agent: string;
  chatId?: DocID;
};

/** A memory backend. Core resolves scopes and checks access before it calls any method. */
export type MemoryAdapter = MemoryOptions & {
  /** The adapter's own collection, if it stores memories in the app's database. */
  collection?: (args: { db: DatabaseAdapter }) => CollectionConfig;
  /** Called once at startup, to open clients. */
  init?: (args: { frogbot: FrogBot }) => Promise<void> | void;
  /** Called after a finished agent turn. The reply never waits for it, and a throw is logged. */
  afterTurn?: (args: MemoryAfterTurnArgs) => Promise<void> | void;
  /**
   * Called before older turns of a chat are summarized, with the messages about to be summarized. Compaction never
   * waits for it, and a throw is logged.
   */
  beforeCompaction?: (args: MemoryBeforeCompactionArgs) => Promise<void> | void;
  /**
   * The memory section of the system prompt, such as a profile. Called once per turn, with every scope the run can
   * read, until it returns text. That text is then frozen with the chat's system prompt, and `context` isn't called
   * again until the next compaction, a change in readable scopes, or the author's own baseline being rebuilt. While it
   * returns `undefined`, the pinned memories are listed. Cache slow lookups yourself.
   */
  context?: (args: MemoryContextArgs) => Promise<string | undefined> | string | undefined;
  sync?: MemorySync;
  /** Adds a memory, or updates the one with the same `key` in the scope. */
  save: (args: MemorySaveArgs) => Promise<Memory>;
  search: (args: MemorySearchArgs) => Promise<MemorySearchHit[]>;
  list: (args: MemoryListArgs) => Promise<MemoryList>;
  get: (args: MemoryGetArgs) => Promise<Memory>;
  update: (args: MemoryUpdateArgs) => Promise<Memory>;
  /** Removes one memory by `id`, or the whole scope without one. */
  forget: (args: MemoryForgetArgs) => Promise<{ deleted: number }>;
};

/** Who a `frogbot.memory` call runs as, and which scope it reaches. */
export type MemoryCallArgs = {
  /** A scope word: `me`, `agent`, `team` or a custom word. */
  scope: string;
  /** The agent slug the `agent` scope and scope functions see. */
  agent?: string;
  /** The chat document scope functions see. */
  chat?: Record<string, unknown>;
  req?: Partial<FrogBotRequest>;
  user?: FrogBotRequest['user'];
  /** Skips `access`. Defaults to `true`, like every Local API operation. */
  overrideAccess?: boolean;
};

/** `frogbot.memory`. */
export type FrogBotMemory = {
  save: (
    args: MemoryCallArgs & { text: string; key?: string; pinned?: boolean },
  ) => Promise<Memory>;
  search: (args: MemoryCallArgs & { query: string; limit?: number }) => Promise<MemorySearchHit[]>;
  list: (
    args: MemoryCallArgs & { pinned?: boolean; limit?: number; page?: number },
  ) => Promise<MemoryList>;
  get: (args: MemoryCallArgs & { id: string }) => Promise<Memory>;
  update: (
    args: MemoryCallArgs & { id: string; text?: string; key?: string | null; pinned?: boolean },
  ) => Promise<Memory>;
  forget: (args: MemoryCallArgs & { id?: string }) => Promise<{ deleted: number }>;
  /** The adapter's `sync`, when it has one. */
  readonly sync?: MemorySync;
};
