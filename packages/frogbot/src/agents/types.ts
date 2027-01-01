import type {
  AgentManifestEntry as ProtocolAgentManifestEntry,
  AgentMode,
  AgentProfile,
  AgentReasoningOption,
  ChatDetail,
} from '@frogbotai/protocol';
import type {
  Agent,
  GenerateTextResult,
  ModelMessage,
  StopCondition,
  StreamTextResult,
  ToolSet,
  UIMessage,
  UIMessageChunk,
} from 'ai';
import type { z } from 'zod';

import type { AIOutput } from '../ai/types.js';
import type { AnyArtifactKind } from '../artifacts/types.js';
import type { ChannelChatAccess } from '../chat/channelAccess.js';
import type { CompactionOptions } from '../chat/compaction/run.js';
import type { ClientToolsOption, MessageDelivery } from '../chat/turn/types.js';
import type { DocID } from '../collections/config/types.js';
import type { MCPServer } from '../mcp/types.js';
import type {
  ChannelPieceInstance,
  PieceAction,
  PieceInstance,
  PieceTriggerReference,
} from '../pieces/types.js';
import type { SkillConfig } from '../skills/types.js';
import type { AnyTool } from '../tools/types.js';
import type { AgentSlug, FrogBotTypes } from '../types/generated.js';
import type { FrogBotRequest } from '../types/request.js';
import type { PromptCacheTtl } from './promptCache.js';
import type { ToolActivitySink, ToolStartSink } from './tools.js';

export type AgentAccess = (args: {
  req: FrogBotRequest;
  agent: AgentInstance;
}) => boolean | Promise<boolean>;

export type AgentModelId = FrogBotTypes['models'];

export type AgentModelOptions = {
  default?: AgentModelId;
  options: '*' | readonly AgentModelId[];
};

export type AgentSchedule =
  { every: `${number}${'s' | 'm' | 'h' | 'd'}`; cron?: never } | { cron: string; every?: never };

export type AgentScheduleContext = {
  agent: AgentInstance;
  req: FrogBotRequest;
  job: { id: DocID; scheduledFor: Date };
};

export type AgentScheduleHandler = (context: AgentScheduleContext) => void | Promise<void>;

export type AgentScheduleTrigger = {
  type: 'schedule';
  slug: string;
  schedule: AgentSchedule;
} & ({ prompt: string; handler?: never } | { prompt?: never; handler: AgentScheduleHandler });

type AgentPieceTriggerInput<TInput extends z.ZodType> =
  Record<string, never> extends z.input<TInput>
    ? { input?: z.input<TInput> }
    : undefined extends z.input<TInput>
      ? { input?: z.input<TInput> }
      : { input: z.input<TInput> };

export type AgentPieceTrigger<TTrigger extends PieceTriggerReference = PieceTriggerReference> =
  TTrigger extends PieceTriggerReference
    ? {
        type?: never;
        trigger: TTrigger;
        handler(args: {
          event: TTrigger extends { output: infer TOutput extends z.ZodType }
            ? z.output<TOutput>
            : unknown;
          agent: AgentInstance;
          req: FrogBotRequest;
        }): Promise<void> | void;
      } & AgentPieceTriggerInput<TTrigger['input']> &
        (TTrigger extends { type: 'polling' } ? { schedule?: AgentSchedule } : { schedule?: never })
    : never;

export type { AgentMode, AgentProfile, AgentReasoningOption };

export type AgentChatOptions = {
  /**
   * How much of a turn's work the agent's chats show, unless the person picked a level on their
   * account page, or `<ChatProvider detail>` or `<Chat detail>` sets it: `verbose` every tool call
   * and thinking block, `normal` each run of them folded into one line,
   * `focus` only the answer.
   * @default 'normal'
   */
  detail?: ChatDetail;
};

/**
 * How the agent's chat turns run, and when a turn that outlives its request stops on its own.
 * Each timeout is in milliseconds, or `false` for no limit.
 */
export type AgentTurnOptions = {
  /**
   * Runs the agent's turns as `frogbot-run-turn` jobs (`true`) or inside the request (`false`).
   * @default the app's `ai.turn.job`, which defaults to `false`
   */
  job?: boolean;
  /**
   * Stops the turn when the model sends nothing for this long while no tool runs.
   * @default 300000 (5 min)
   */
  idleTimeoutMs?: number | false;
  /**
   * Stops the turn when a running tool calls neither `ctx.output` nor `ctx.heartbeat()` for this long.
   * @default 600000 (10 min)
   */
  toolIdleTimeoutMs?: number | false;
  /**
   * Stops the turn this long after it started, however busy it is.
   * @default false
   */
  maxDurationMs?: number | false;
};

/**
 * An environment as a function returns it: a name, or a whole environment object for a plugin to read. A chat's VM
 * starts from the object's `name`.
 */
export type AgentEnvironmentValue = string | ({ name: string } & Record<string, unknown>);

/**
 * The environment the VM of each chat with an agent starts from: a name, or a function of the request and chat ID.
 * Read a saved selection on the chat to keep the same revision until the VM is created.
 */
export type AgentEnvironment =
  | string
  | ((args: {
      req: FrogBotRequest;
      chatId: number | string;
    }) => AgentEnvironmentValue | Promise<AgentEnvironmentValue>);

export type AgentCoordinator = {
  /** Slugs of the configured agents a thread may run. */
  agents: readonly AgentSlug[];
  /**
   * Most threads of one chat that may be working or waiting on a person at once.
   * @default 4
   */
  maxActive?: number;
  /**
   * Most turns this agent's chat runs on its own, to read thread results, since a person last
   * wrote in it. Results that come after that wait until a person writes or resumes the chat.
   * @default 3
   */
  maxWakes?: number;
};

/** Builds an agent's instructions once per run from that run's request. */
export type AgentInstructions = ({ req }: { req: FrogBotRequest }) => string | Promise<string>;

export type AgentConfig<TTrigger extends PieceTriggerReference = PieceTriggerReference> = {
  slug: string;
  model?: AgentModelId | AgentModelOptions;
  /** Fixed text, or a function called once per run with the run's `req`. */
  instructions: string | AgentInstructions;
  profile?: AgentProfile;
  /** `primary`: people chat with it. `subagent`: only other agents call it, and direct chat turns are refused. Default: `all`. */
  mode?: AgentMode;
  /** Keeps the agent out of the chat's pickers and @mentions. Other agents can still call it. */
  hidden?: boolean;
  /** The agent's place in the admin panel. */
  admin?: {
    /**
     * Gives the agent its own chat page at `/admin/agents/<slug>`, locked to this agent, and a link
     * in the sidebar's Agents section. Subagents and hidden agents never get one.
     * @default true
     */
    page?: boolean;
  };
  channels?: readonly ChannelPieceInstance[];
  skills?: readonly SkillConfig[];
  /**
   * Shows an agent with coding tools its chat repo's own rules: the root `AGENTS.md`, else `CLAUDE.md`, and the skills in
   * `.claude/skills` and `.agents/skills` when a chat starts, and a folder's own `AGENTS.md` when `read` goes there.
   * Repo text is fenced as the repo's, and never changes tools, access or approval. `false` reads none of it.
   * @default true
   */
  repoContext?: boolean;
  /**
   * Agents this agent may consult. Gives it the `ask_agent` tool; each slug must name another
   * configured agent whose `mode` is `subagent` or `all`.
   */
  asks?: readonly string[];
  /**
   * Agents this agent may hand work to in background threads: their slugs, or an object with
   * `agents` and the limits. Gives it `start_thread`, `list_threads`, `read_thread` and
   * `message_thread` in a person's own chat, never in a thread or a consult.
   */
  coordinator?: readonly AgentSlug[] | AgentCoordinator;
  /** Gives the agent the memory tools and its memories in the prompt. Needs the root `memory` adapter. */
  memory?: boolean;
  /** The environment the VM of each chat with it starts from. */
  environment?: AgentEnvironment;
  /**
   * How long Claude keeps this agent's prompt cache. `'auto'` (the default) uses 1 hour for chat turns, where a person
   * reads and replies, and 5 minutes for one-off, schedule and trigger runs, whose steps are seconds apart.
   */
  promptCache?: { ttl?: PromptCacheTtl };
  /**
   * Gives the agent `chat_search` and `chat_read` over the person's own earlier chats. `true`
   * reads their chats with every agent they can still use; `{ chats: 'agent' }` only this agent's.
   */
  chatSearch?: boolean | { chats: 'all' | 'agent' };
  tools?: readonly (AnyTool | PieceAction | PieceInstance | MCPServer)[];
  inheritTools?: false;
  /** How the agent's chats show its work. */
  chat?: AgentChatOptions;
  /** Kinds of artifacts the agent creates and edits with the person in the chat's side panel. */
  artifacts?: readonly AnyArtifactKind[];
  stopWhen?: StopCondition<ToolSet> | StopCondition<ToolSet>[];
  /** Most tokens each model call may write. Lowered to the picked model's own output limit. */
  maxOutputTokens?: number;
  /** Sampling temperature sent on every model call; not sent when unset. */
  temperature?: number;
  /** Nucleus sampling, from 0 to 1, sent on every model call; not sent when unset. */
  topP?: number;
  /** Text that ends the model's reply when it is generated. */
  stopSequences?: string[];
  /** AI SDK provider options, keyed by provider and deep merged. A reasoning level picked in the chat and the prompt cache key win on a clash; these win over the model's default reasoning. */
  providerOptions?: Record<string, unknown>;
  /**
   * Stops a chat turn when the client streaming it disconnects, as JSON requests always do. By
   * default a turn streamed to a chat keeps running after its tab closes, until it ends, a person
   * stops it, or a `turn` timeout fires.
   */
  stopOnDisconnect?: boolean;
  /** Timeouts for chat turns that keep running after their request. */
  turn?: AgentTurnOptions;
  access?: AgentAccess;
  triggers?: readonly (AgentPieceTrigger<TTrigger> | AgentScheduleTrigger)[];
};

export type SanitizedAgentConfig = Omit<AgentConfig, 'model' | 'tools' | 'coordinator'> & {
  coordinator?: AgentCoordinator;
  model: { default: AgentModelId; options: readonly AgentModelId[] };
  tools?: readonly AnyTool[];
  /** MCP servers from `tools`, the agent's own after the root ones it inherits. */
  mcp?: readonly MCPServer[];
  /** Skill discovery lines, appended after the instructions on every run. */
  skillLines?: readonly string[];
};

export type AgentSelection = {
  model?: AgentModelId;
  reasoning?: string;
};

export type AgentManifestEntry = ProtocolAgentManifestEntry<AgentModelId>;

export type AgentManifest = {
  defaultAgent: string;
  agents: AgentManifestEntry[];
  /** `false` when `ai.chat.pickers` turns the chat's agent and model pickers off. */
  pickers?: false;
};

type AgentRunOpts = (
  { prompt: string; messages?: never } | { prompt?: never; messages: UIMessage[] | ModelMessage[] }
) & {
  req?: FrogBotRequest;
  overrideAccess?: boolean;
  abortSignal?: AbortSignal;
  autoApprove?: boolean;
};

export type AgentGenerateOpts<O extends AIOutput = never> = AgentRunOpts &
  AgentSelection & {
    chatId?: DocID;
    output?: O;
  };

export type AgentStreamOpts<O extends AIOutput = never> = AgentRunOpts &
  AgentSelection & { output?: O };

export type AgentStreamMessageOpts = AgentRunOpts & {
  chatId: DocID;
  channelAccess?: ChannelChatAccess;
  clientTools?: ClientToolsOption;
  delivery?: MessageDelivery;
  /**
   * Waits for the reply. `false` starts the turn and resolves at once with its `turnId`, without
   * the reply: read it from the chat's stream, `GET /api/agents/<slug>/chats/<chatId>/stream`.
   * @default true
   */
  wait?: boolean;
};

export type AgentGenerateResult<O extends AIOutput = never> = GenerateTextResult<
  ToolSet,
  Record<string, unknown>,
  O
>;

export type AgentStreamResult<O extends AIOutput = never> = StreamTextResult<
  ToolSet,
  Record<string, unknown>,
  O
>;

export type AgentStreamMessageResult = AgentStreamResult & {
  chatId: DocID;
  uiMessageStream: ReadableStream<UIMessageChunk>;
  persistence: Promise<void>;
};

export type AgentStreamMessageQueuedResult = {
  status: 'queued';
  chatId: DocID;
  messageId: string;
  delivery: MessageDelivery;
};

/** What `streamMessage` resolves with under `wait: false`, once the turn has started. */
export type AgentStreamMessageStartedResult = {
  status: 'started';
  chatId: DocID;
  turnId: string;
};

/**
 * What `streamMessage` resolves with when another runner took the turn's job, so the reply streams
 * there. Read it from the chat's stream, `GET /api/agents/<slug>/chats/<chatId>/stream`.
 */
export type AgentStreamMessageRunningResult = {
  status: 'running';
  chatId: DocID;
  turnId: string;
};

/** `streamMessage`, typed by `wait`: `false` never resolves with the reply. */
export type AgentStreamMessage = <TWait extends boolean | undefined = undefined>(
  opts: AgentStreamMessageOpts & { wait?: TWait },
) => Promise<
  TWait extends false
    ? AgentStreamMessageQueuedResult | AgentStreamMessageStartedResult
    : AgentStreamMessageResult | AgentStreamMessageQueuedResult | AgentStreamMessageRunningResult
>;

export type AgentCallOptions = {
  req?: FrogBotRequest;
  overrideAccess?: boolean;
  runId?: string;
  chatId?: DocID;
  replyCreatedAt?: string;
  selection?: AgentSelection;
  clientTools?: ClientToolsOption;
  autoApprove?: boolean;
  /** Set by chat turns: compacts the chat's history when it nears the model's window. */
  compaction?: CompactionOptions;
  /** Set by chat turns a person paces, so `promptCache.ttl: 'auto'` keeps the cache for an hour. */
  humanPaced?: boolean;
  /** `false` skips the memory adapter's `afterTurn`, as a consult does: its input is another agent's words. */
  remember?: false;
  /** Set by chat turns: receives each tool call's live output and heartbeats. */
  onToolActivity?: ToolActivitySink;
  /** Set by job turns: records each tool call before it runs. */
  onToolStart?: ToolStartSink;
  /** Set by a job turn that resumed: its first model call ends with the restart note. */
  resumed?: true;
};

export type AgentInstance = {
  slug: string;
  config: SanitizedAgentConfig;
  aiAgent: Agent<AgentCallOptions, ToolSet, Record<string, unknown>, never>;
  generate: <O extends AIOutput = never>(
    opts: AgentGenerateOpts<O>,
  ) => Promise<AgentGenerateResult<O>>;
  stream: <O extends AIOutput = never>(opts: AgentStreamOpts<O>) => Promise<AgentStreamResult<O>>;
  streamMessage: AgentStreamMessage;
};

export type AgentRegistry = Record<AgentSlug, AgentInstance>;
