import type { AfterToolCallHook, BeforeToolCallHook, TransformToolInputHook } from 'frogbot';

export const hookedAgentSlug = 'hooked';

/** Each hook call as `<hook>:<source>`, while `control.trace` is on. */
export const hookLog: string[] = [];

/** Each `execute` of the test tools. */
export const toolRuns: Array<{ tool: string; input: unknown; mode?: string; chat?: unknown }> = [];

/** Each turn hook call. */
export const turnLog: Array<{
  hook: string;
  turnId: string;
  outcome?: string;
  parts?: number;
  mode?: string;
}> = [];

/** What the `lookup` tool's `access` and `approval` saw. */
export const modeLog: Array<{ at: string; mode?: string; chat?: unknown }> = [];

/** What the agent's hooks do in the current test. */
export const control: {
  trace?: boolean;
  upperCase?: boolean;
  /** Upper-case only in this mode. */
  upperCaseIn?: string;
  transformThrows?: boolean;
  transform?: TransformToolInputHook;
  decide?: BeforeToolCallHook;
  decideLater?: BeforeToolCallHook;
  after?: AfterToolCallHook;
  context?: string;
} = {};

export function resetHooks() {
  hookLog.length = 0;
  toolRuns.length = 0;
  turnLog.length = 0;
  modeLog.length = 0;

  for (const key of Object.keys(control)) delete control[key as keyof typeof control];
}
