import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type { VMExecExit, VMTargetArgs } from '../../vm/types.js';
import { quoted } from '../summary.js';
import type { Tool, ToolCtx, ToolSummaryCall } from '../types.js';
import { cleanOutput, cutOutput, OUTPUT_LIMITS, takeWithin } from './cut.js';
import { type CodingToolOptions, toolOptions } from './options.js';
import { onChatVM } from './vm.js';

/** A foreground command's timeout when the call sets none: 2 minutes, as in OpenCode. */
export const DEFAULT_TIMEOUT_MS = 120_000;

const MAX_LOG_BYTES = 64 * 1024 * 1024;

const LOG_DIR = '/tmp/frogbot/bash';

const MAX_OUTPUT_READS = 50;

/** Set on every command, so tools that would wait for a person, a pager or a colour terminal don't. */
export const COMMAND_ENV = { CI: '1', GIT_TERMINAL_PROMPT: '0', PAGER: 'cat', TERM: 'dumb' };

const decoder = () => new TextDecoder('utf-8', { fatal: false });

/** How a command ended, in OpenCode's field names. */
export type BashEnd = { exit?: number; signal?: string; timeout?: true };

export type BashResult = BashEnd & {
  output: string;
  truncated: boolean;
  /** The VM file with the full output, when `output` was cut. */
  outputPath?: string;
};

export type BashBackground = { shellId: string };

export type BashOutputResult = BashEnd & {
  output: string;
  /** Pass it as the next `after`. */
  next: number;
  running: boolean;
  /** More output is waiting after `next`, past what one call shows. */
  more: boolean;
};

function endOf(exit: VMExecExit): BashEnd {
  return {
    exit: exit.code,
    ...(exit.reason === 'killed' ? { signal: 'SIGKILL' } : {}),
    ...(exit.reason === 'timeout' ? { timeout: true as const } : {}),
  };
}

function endLine(end: BashEnd): string {
  if (end.timeout) return 'Timed out. Retry with a larger `timeout` if it needs longer.';

  if (end.signal) return `Killed (${end.signal}).`;

  return `Exit code ${end.exit ?? 'unknown'}.`;
}

function failed(output: BashEnd | undefined): boolean {
  return Boolean(output && (output.timeout || output.signal || (output.exit ?? 0) !== 0));
}

class Collected {
  private readonly parts: string[] = [];
  private readonly text = decoder();
  private bytes = 0;
  private dropped = 0;

  add(data: Uint8Array): void {
    if (this.bytes + data.byteLength > MAX_LOG_BYTES) {
      this.dropped += data.byteLength;

      return;
    }

    this.bytes += data.byteLength;
    this.parts.push(this.text.decode(data, { stream: true }));
  }

  lost(from: number, to: number): void {
    this.parts.push(`\n[output from byte ${from} to ${to} was lost]\n`);
  }

  done(): string {
    this.parts.push(this.text.decode());

    if (this.dropped) this.parts.push(`\n[${this.dropped} more bytes were not kept]`);

    return cleanOutput(this.parts.join(''));
  }
}

const bashInput = z
  .object({
    command: z.string().min(1).describe('The shell command, run with `bash -c`.'),
    workdir: z
      .string()
      .min(1)
      .optional()
      .describe(
        "The directory to run it in. Defaults to the VM's working directory. Prefer this to `cd` in the command.",
      ),
    timeout: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe(
        `Milliseconds before the command is killed; 0 turns it off. Defaults to ${DEFAULT_TIMEOUT_MS} in the foreground and none in the background.`,
      ),
    background: z
      .boolean()
      .optional()
      .describe(
        'Run it in the background, such as a dev server or a long build, and return a `shellId` at once. Read its output with `bash_output` and stop it with `bash_kill`. No `&` needed.',
      ),
  })
  .strict();

type BashInput = z.output<typeof bashInput>;

function startArgs(input: BashInput) {
  const timeout = input.timeout ?? (input.background ? 0 : DEFAULT_TIMEOUT_MS);

  return {
    command: ['bash', '-c', input.command],
    env: COMMAND_ENV,
    ...(input.workdir ? { cwd: input.workdir } : {}),
    ...(timeout > 0 ? { timeoutMs: timeout } : {}),
  };
}

async function saveLog(ctx: ToolCtx, target: VMTargetArgs, execId: string, text: string) {
  const path = `${LOG_DIR}/${execId}.log`;

  try {
    await ctx.req.frogbot.vm.files.mkdir({ ...target, path: LOG_DIR });

    await ctx.req.frogbot.vm.files.write({
      ...target,
      path,
      body: new TextEncoder().encode(text),
    });

    return path;
  } catch {
    return undefined;
  }
}

async function runForeground(
  ctx: ToolCtx,
  target: VMTargetArgs,
  execId: string,
  input: BashInput,
): Promise<BashResult> {
  const collected = new Collected();
  let end: BashEnd = {};

  for await (const event of ctx.req.frogbot.vm.exec.run({
    ...target,
    ...startArgs(input),
    execId,
    ...(ctx.abortSignal ? { signal: ctx.abortSignal } : {}),
  })) {
    if (event.type === 'output') collected.add(event.data);
    else if (event.type === 'lost') collected.lost(event.from, event.to);
    else end = endOf(event);
  }

  const text = collected.done();
  const cut = cutOutput(text, {});

  if (!cut.truncated) return { output: text, truncated: false, ...end };

  const outputPath = await saveLog(ctx, target, execId, text);

  return {
    output: cutOutput(text, outputPath ? { where: outputPath } : {}).text,
    truncated: true,
    ...end,
    ...(outputPath ? { outputPath } : {}),
  };
}

function summarizeRuns(calls: ToolSummaryCall<BashInput, BashResult | BashBackground>[]): string {
  const ended = (output: BashResult | BashBackground | undefined) =>
    output && !('shellId' in output) ? output : undefined;

  if (calls.length === 1) {
    const [call] = calls;
    const output = ended(call.output);
    const ran = quoted(call.input.command, (command) => `ran ${command}`, 'ran a command');

    if (!output || !failed(output)) return ran;

    return output.timeout ? `${ran}, timed out` : `${ran}, exit ${output.signal ?? output.exit}`;
  }

  const failures = calls.filter(({ output }) => failed(ended(output))).length;

  return `ran ${calls.length} commands${failures ? `, ${failures} failed` : ''}`;
}

/**
 * The `bash` tool: runs `bash -c <command>` in the chat's VM, with `CI=1`, no pager, no colour and no stdin.
 * Returns the output, ANSI and progress lines stripped, with the exit first; output past the tool's limits keeps
 * its first and last lines and saves the rest to `outputPath`. `background: true` returns a `shellId` instead.
 */
export function bash(
  options: CodingToolOptions = {},
): Tool<typeof bashInput, BashResult | BashBackground> {
  const shared = toolOptions('bash', options);

  return {
    slug: 'bash',
    label: { en: 'Run command' },
    summary: ({ calls }) => summarizeRuns(calls),
    description: [
      "Run a shell command in this chat's VM, a Linux machine of its own, and return its output.",
      'Quote paths with spaces. Prefer `workdir` to `cd`.',
      'Long output keeps its first and last lines, and the full output is saved to `outputPath`, which a later command can search.',
      'A foreground command times out after 2 minutes unless `timeout` says otherwise.',
      'Use `background: true` for servers and long builds, then `bash_output` to read them.',
    ].join(' '),
    inputSchema: bashInput,
    annotations: { readOnlyHint: false, destructiveHint: true },
    ...shared,
    async execute(input, ctx) {
      const execId = `bash-${ctx.agent.toolCallId ?? randomUUID()}`;

      return onChatVM(ctx, async (target) => {
        if (!input.background) return runForeground(ctx, target, execId, input);

        await ctx.req.frogbot.vm.exec.start({ ...target, ...startArgs(input), execId });

        return { shellId: execId };
      });
    },
    modelOutput(output) {
      if ('shellId' in output) {
        return {
          text: `Running in the background as shell ${output.shellId}. Read its output with bash_output and stop it with bash_kill.`,
        };
      }

      return { text: `${endLine(output)}\n${output.output || '(no output)'}` };
    },
  };
}

type Segment = { lost: { from: number; to: number } } | { offset: number; data: Uint8Array };

function bytesIn(segments: Segment[]): number {
  return segments.reduce(
    (sum, segment) => sum + ('data' in segment ? segment.data.byteLength : 0),
    0,
  );
}

function pageOf(segments: Segment[], end: number): { segments: Segment[]; next: number } {
  const data = segments.flatMap((segment) => ('data' in segment ? [segment.data] : []));
  const joined = new Uint8Array(bytesIn(segments));
  let at = 0;

  for (const part of data) {
    joined.set(part, at);
    at += part.byteLength;
  }

  const { taken } = takeWithin(joined, OUTPUT_LIMITS);

  if (taken.byteLength === joined.byteLength) return { segments, next: end };

  const kept: Segment[] = [];
  let left = taken.byteLength;

  for (const segment of segments) {
    if (!('data' in segment)) {
      kept.push(segment);
      continue;
    }

    if (left < segment.data.byteLength) {
      kept.push({ offset: segment.offset, data: segment.data.subarray(0, left) });

      return { segments: kept, next: segment.offset + left };
    }

    kept.push(segment);
    left -= segment.data.byteLength;
  }

  return { segments: kept, next: end };
}

const bashOutputInput = z
  .object({
    shellId: z.string().min(1).describe('The `shellId` that `bash` returned.'),
    after: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe(
        'The `next` an earlier call returned, to read only newer output. Defaults to 0, all of it.',
      ),
  })
  .strict();

/** The `bash_output` tool: the output a background command printed after `after`, the next offset, and its exit once it ended. */
export function bashOutput(
  options: CodingToolOptions = {},
): Tool<typeof bashOutputInput, BashOutputResult> {
  const shared = toolOptions('bashOutput', options);

  return {
    slug: 'bash_output',
    label: { en: 'Read command output' },
    summary: ({ calls }) =>
      calls.length === 1
        ? 'checked a background command'
        : `checked background commands ${calls.length} times`,
    description:
      'Read the new output of a command `bash` started in the background, and its exit once it ended. Pass the `next` it returned as `after` to read only what came since.',
    inputSchema: bashOutputInput,
    annotations: { readOnlyHint: true, openWorldHint: false },
    ...shared,
    async execute(input, ctx) {
      return onChatVM(ctx, async (target) => {
        const segments: Segment[] = [];
        let next = input.after ?? 0;
        let exit: VMExecExit | undefined;
        let read = 0;

        for (; read < MAX_OUTPUT_READS; read += 1) {
          const page = await ctx.req.frogbot.vm.exec.read({
            ...target,
            execId: input.shellId,
            after: next,
            waitMs: read === 0 ? 1_000 : 0,
          });

          if (page.lost) segments.push({ lost: page.lost });

          for (const chunk of page.chunks) {
            segments.push({ offset: chunk.offset, data: chunk.data });
          }

          const moved = page.next !== next;

          next = page.next;
          exit = page.exit;

          if (exit || !moved || bytesIn(segments) > OUTPUT_LIMITS.bytes) break;
        }

        const page = pageOf(segments, next);
        const collected = new Collected();

        for (const segment of page.segments) {
          if ('lost' in segment) collected.lost(segment.lost.from, segment.lost.to);
          else collected.add(segment.data);
        }

        const more = page.next !== next;

        if (more) exit = undefined;

        next = page.next;

        return {
          output: collected.done(),
          next,
          running: !exit,
          more,
          ...(exit ? endOf(exit) : {}),
        };
      });
    },
    modelOutput(output) {
      const state = output.more
        ? `More output waiting: call again with after: ${output.next}.`
        : output.running
          ? 'Still running.'
          : endLine(output);

      return {
        text: `${state} Next offset: ${output.next}.\n${output.output || '(no new output)'}`,
      };
    },
  };
}

const bashKillInput = z
  .object({ shellId: z.string().min(1).describe('The `shellId` that `bash` returned.') })
  .strict();

/** The `bash_kill` tool: stops a command `bash` started in the background. */
export function bashKill(
  options: CodingToolOptions = {},
): Tool<typeof bashKillInput, { shellId: string; killed: true }> {
  const shared = toolOptions('bashKill', options);

  return {
    slug: 'bash_kill',
    label: { en: 'Stop command' },
    summary: ({ calls }) =>
      calls.length === 1
        ? 'stopped a background command'
        : `stopped ${calls.length} background commands`,
    description: 'Stop a command `bash` started in the background.',
    inputSchema: bashKillInput,
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    ...shared,
    async execute(input, ctx) {
      await onChatVM(ctx, (target) =>
        ctx.req.frogbot.vm.exec.kill({ ...target, execId: input.shellId }),
      );

      return { shellId: input.shellId, killed: true };
    },
  };
}
