import type { I18nClient } from '@payloadcms/translations';
import type { LabelFunction, StaticLabel } from 'payload';
import type { z } from 'zod';

import type { FrogBotComponent } from '../admin/types.js';
import type { PendingCall } from '../chat/turn/types.js';
import type { CollectionSlug } from '../types/generated.js';
import type { FrogBotRequest } from '../types/request.js';
import type { ToolApprovalOption } from './approval.js';

export type ToolCtx = {
  req: FrogBotRequest;
  /**
   * The agent running the call. `toolCallId` is this call's ID inside a model's turn, which
   * `updateToolOutput` takes to change the call's stored result later.
   */
  agent: { slug: string; runId: string; chatId?: number | string; toolCallId?: string };
  /**
   * Whether the run is trusted: `true` on code-started runs such as schedules, `false` when a
   * person is chatting. Forward it to Local API calls so they skip access only on trusted runs.
   */
  overrideAccess: boolean;
  /**
   * Aborts when the run stops, such as when a person stops the turn. Pass it to long work, such
   * as a fetch or another agent's run, so it stops too. Over MCP, it aborts when the client
   * cancels the call. Absent outside a model's tool call.
   */
  abortSignal?: AbortSignal;
};

/** What every tool has, server or client. */
export type BaseTool<TSchema extends z.ZodType> = {
  /** A client component path that draws the call. It gets `placement: 'card' | 'panel'`. */
  component?: FrogBotComponent;
  /**
   * Lets the call's `component` open in the chat's side panel: `true` adds Open to its card, and
   * `'auto'` also opens the panel when a call starts, if the panel is closed.
   */
  panel?: true | 'auto';
  /**
   * Where a call's card shows while it waits for a person: leave it out to keep the card in the
   * thread with the composer still usable, or `'composer'` to show the card in the composer's
   * place until it's answered. Once answered, the card is back in the thread. It applies to a
   * client tool's question and to a server tool's `approval`.
   */
  position?: 'composer';
  slug: string;
  description: string;
  inputSchema: TSchema;
};

/**
 * A name people see: a string, one string per language (`{ en: 'Read page', de: 'Seite lesen' }`),
 * or a function of the reader's `i18n`.
 */
export type ToolLabel = LabelFunction | StaticLabel;

/** One finished call a tool's `summary` reads. A call still running or stopped is never passed. */
export type ToolSummaryCall<TInput = unknown, TOutput = unknown> = {
  input: TInput;
  output?: TOutput;
};

/**
 * The words a folded chat line uses for a tool's calls, in the past tense, such as `'read 3 pages'`:
 * a string, one string per language, or a function of only this tool's calls in the line and the
 * reader's `i18n`. Without one, the line shows the tool's label and a count.
 */
export type ToolSummary<TInput = unknown, TOutput = unknown> =
  | StaticLabel
  | {
      summarize(args: {
        calls: ToolSummaryCall<TInput, TOutput>[];
        i18n: I18nClient;
        t: I18nClient['t'];
      }): string;
    }['summarize'];

/** How much of a tool's result the model sees. Results past either limit are cut to whole lines. */
export type ToolOutputLimits = {
  /** @default 2000 */
  lines?: number;
  /** UTF-8 bytes. @default 51200 (50 KiB) */
  bytes?: number;
};

/** What the model sees of a tool call: its text, and saved files as `file:<id>` or `asset:<id>`. */
export type ToolModelOutput = {
  text: string;
  /** Pointers to saved files, such as the `id` that `createPieceFile` returns. */
  files?: string[];
};

/** A tool's `modelOutput`: what the model sees of one finished call's result. */
export type ToolModelOutputOf<TOutput = unknown> = {
  modelOutput(output: TOutput): ToolModelOutput;
}['modelOutput'];

export type Tool<TSchema extends z.ZodType = z.ZodType, TResult = unknown> = BaseTool<TSchema> & {
  /** The name people see, such as `Exa: Search`. Defaults to `slug`. */
  label?: ToolLabel;
  /** The words a folded chat line uses for this tool's calls, such as `'read 3 pages'`. */
  summary?: ToolSummary<z.infer<TSchema>, Awaited<TResult>>;
  /**
   * Whether the `component` card stays out of folded chat lines, at every detail level. Set it on
   * an interactive card, such as an artifact or a question; leave it off for a display card, such
   * as search results, which folds with its run and shows when the line opens. A tool with
   * `artifact: true` always keeps its own row.
   * @default `true` with `panel`, otherwise `false`
   */
  ownRow?: boolean;
  /**
   * The tool changes an artifact, as an artifact kind's own tool may: its input names the artifact
   * as `id` and its result returns `{ id, revision }`. The chat draws its calls with the artifact
   * card, which marks the open artifact as being edited while the call runs and then shows the
   * revision it saved.
   */
  artifact?: boolean;
  execute: (input: z.infer<TSchema>, ctx: ToolCtx) => TResult | Promise<TResult>;
  /**
   * Limits on the result the model sees; `false` sends it whole. The chat keeps the full result.
   * @default { lines: 2000, bytes: 51200 }
   */
  maxOutput?: ToolOutputLimits | false;
  /**
   * What the model sees of a finished call, in place of the result: `text`, cut by `maxOutput`,
   * and the saved files in `files`, which the model gets as images or documents. The chat keeps
   * the full result and never the files' bytes: core reads each file again, with the run's access,
   * whenever the call is sent to a model. A file that no longer loads becomes a line naming it.
   * Keep it pure: it runs on every replay of the chat. It receives the result with object keys in
   * a fixed order.
   */
  modelOutput?: ToolModelOutputOf<Awaited<TResult>>;
  /**
   * Whether a person approves each call before `execute` runs: `'ask'` pauses unless the chat
   * auto-approves, `'required'` always pauses, and a function decides per call.
   * @default false
   */
  approval?: ToolApprovalOption;
  /**
   * Whether the run's user is offered this tool. Checked once per run, before the first model
   * call; a tool it denies, or whose rule throws, is left out and can't be called. Trusted runs
   * (`overrideAccess: true`) skip it.
   */
  access?: ToolAccess;
  /**
   * The records a finished call drew on. Each shows as a source under the answer in the chat,
   * once per record in a message, linking to its edit page. Runs after `execute` with the same
   * `ctx`; the model never sees what it returns. When it throws, the error is logged and the call
   * adds no sources.
   */
  sources?: (
    result: TResult,
    ctx: ToolCtx,
    input: z.infer<TSchema>,
  ) => ToolSource[] | Promise<ToolSource[]>;
  /**
   * What a finished call did to each record it wrote. The chat shows the fields that changed, with
   * their values before and after, in the call's card. Core keeps only the fields that differ,
   * leaves out hidden fields and fields the run's user may not read, and formats the rest. Runs
   * after `execute` with the same `ctx`; the model never sees what it returns. When it throws, the
   * error is logged and the call shows no changes. Keep raw records out of `execute`'s result: the
   * chat stores the result as it is and the model sees it, unfiltered. Keep them beside it, such
   * as in a `WeakMap` keyed by the result.
   */
  changes?: (
    result: TResult,
    ctx: ToolCtx,
    input: z.infer<TSchema>,
  ) => ToolChange[] | Promise<ToolChange[]>;
  /** Hints for clients about what a call does. FrogBot doesn't act on them; MCP clients may. */
  annotations?: ToolAnnotations;
};

/** What a tool call does, in the shape of MCP's tool annotations. Each field is a hint. */
export type ToolAnnotations = {
  /** The name clients show. */
  title?: string;
  /** The tool only reads. @default false */
  readOnlyHint?: boolean;
  /** The tool may delete or overwrite. Meaningless when `readOnlyHint` is true. @default true */
  destructiveHint?: boolean;
  /** Calling it again with the same input does nothing more. @default false */
  idempotentHint?: boolean;
  /** The tool reaches outside the app, such as Slack or the web. @default true */
  openWorldHint?: boolean;
};

/** A record a tool call drew on. `title` defaults to the `id`. */
export type ToolSource = {
  collection: CollectionSlug;
  id: number | string;
  title?: string;
};

/**
 * What a finished call did to one record. Core keeps the fields that differ, drops what the run's
 * user may not read, and formats the rest.
 */
export type ToolChange = {
  collection: CollectionSlug;
  id: number | string;
  /** `draft` when the write saved a draft. A saved record with no changed field shows as unchanged. */
  status: 'saved' | 'draft' | 'failed';
  /** The record's data before the call. */
  before?: Record<string, unknown>;
  /** The record's data as saved. */
  after?: Record<string, unknown>;
  /** Why a `failed` record wasn't changed. */
  message?: string;
};

/** Decides whether a run is offered a server tool. */
export type ToolAccess = (args: {
  req: FrogBotRequest;
  agent: ToolCtx['agent'];
  tool: { slug: string };
}) => boolean | Promise<boolean>;

export type ClientToolAccess = (args: {
  req: FrogBotRequest;
  call: PendingCall;
}) => boolean | Promise<boolean>;

/**
 * Checks a parsed answer against the stored call, with the answering person's `req` for what only
 * the server knows, such as whether they may read the record the answer names. Returns `true` to
 * accept or a message to refuse it with.
 */
export type ClientToolValidate = (args: {
  req: FrogBotRequest;
  input: unknown;
  output: unknown;
}) => true | string | Promise<true | string>;

export type ClientToolConfig = {
  kind: string;
  access?: ClientToolAccess;
  validate?: ClientToolValidate;
};

export type ClientTool<
  TSchema extends z.ZodType = z.ZodType,
  TOutputSchema extends z.ZodType = z.ZodType,
> = BaseTool<TSchema> & {
  /** The name people see, such as `Ask a question`. Defaults to `slug`. */
  label?: ToolLabel;
  /** The words a folded chat line uses for this tool's calls, such as `'asked a question'`. */
  summary?: ToolSummary<z.infer<TSchema>, z.infer<TOutputSchema>>;
  /**
   * Whether the `component` card stays out of folded chat lines, at every detail level. Set it on
   * an interactive card, such as an artifact or a question; leave it off for a display card, such
   * as search results, which folds with its run and shows when the line opens.
   * @default true
   */
  ownRow?: boolean;

  outputSchema: TOutputSchema;
  client: ClientToolConfig;
  /**
   * The records an answered call drew on, read from the answer once the turn goes on. Each shows
   * as a source under the answer, as a server tool's do. Runs with the turn's `ctx`; the model never
   * sees what it returns. When it throws, the error is logged and the call adds no sources.
   */
  sources?: (
    output: z.infer<TOutputSchema>,
    ctx: ToolCtx,
    input: z.infer<TSchema>,
  ) => ToolSource[] | Promise<ToolSource[]>;
  execute?: never;
  approval?: never;
  access?: never;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a type-erased container, like the AI SDK ToolSet
export type AnyTool = Tool<any, any> | AnyClientTool;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a type-erased container, like the AI SDK ToolSet
export type AnyClientTool = ClientTool<any, any>;

export function isClientTool(tool: AnyTool): tool is AnyClientTool {
  return 'client' in tool && tool.client !== undefined;
}
