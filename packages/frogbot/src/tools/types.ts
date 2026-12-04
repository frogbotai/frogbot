import type { z } from 'zod';

import type { FrogBotComponent } from '../admin/types.js';
import type { PendingCall } from '../chat/turn/types.js';
import type { CollectionSlug } from '../types/generated.js';
import type { FrogBotRequest } from '../types/request.js';
import type { ToolApprovalOption } from './approval.js';

export type ToolCtx = {
  req: FrogBotRequest;
  agent: { slug: string; runId: string; chatId?: number | string };
  /**
   * Whether the run is trusted: `true` on code-started runs such as schedules, `false` when a
   * person is chatting. Forward it to Local API calls so they skip access only on trusted runs.
   */
  overrideAccess: boolean;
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
  slug: string;
  description: string;
  inputSchema: TSchema;
};

/** How much of a tool's result the model sees. Results past either limit are cut to whole lines. */
export type ToolOutputLimits = {
  /** @default 2000 */
  lines?: number;
  /** UTF-8 bytes. @default 51200 (50 KiB) */
  bytes?: number;
};

export type Tool<TSchema extends z.ZodType = z.ZodType, TResult = unknown> = BaseTool<TSchema> & {
  /** The name people see, such as `Exa: Search`. Defaults to `slug`. */
  label?: string;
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
  sources?: (result: TResult, ctx: ToolCtx) => ToolSource[] | Promise<ToolSource[]>;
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

export type ClientToolValidate = (args: { input: unknown; output: unknown }) => true | string;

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
  label?: string;
  outputSchema: TOutputSchema;
  client: ClientToolConfig;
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
