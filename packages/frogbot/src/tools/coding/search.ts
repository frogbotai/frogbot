import { z } from 'zod';

import type { VMTargetArgs } from '../../vm/types.js';
import { quoted } from '../summary.js';
import type { Tool, ToolCtx, ToolSummaryCall } from '../types.js';
import { refuse } from './files.js';
import { type CodingToolOptions, toolOptions } from './options.js';
import { onChatVM } from './vm.js';

/** How many files or matching lines a search returns when the call sets no `limit`, as in OpenCode. */
export const DEFAULT_SEARCH_LIMIT = 100;

const MAX_SEARCH_LIMIT = 2_000;

const MAX_MATCH_COLUMNS = 500;

const MAX_SEARCH_BYTES = 8 * 1024 * 1024;

const RG = ['sh', '-c', 'command -v rg >/dev/null 2>&1 || exit 127; exec rg "$@"', 'rg'];

export type GlobResult = { files: string[]; truncated: boolean };

export type GrepMatch = { path: string; line: number; text: string };

export type GrepResult = { matches: GrepMatch[]; truncated: boolean };

const limitField = z
  .number()
  .int()
  .min(1)
  .max(MAX_SEARCH_LIMIT)
  .optional()
  .describe(`The most results to return. Defaults to ${DEFAULT_SEARCH_LIMIT}.`);

const pathField = z
  .string()
  .min(1)
  .optional()
  .describe("The directory to search. Defaults to the VM's working directory.");

async function ripgrep(
  ctx: ToolCtx,
  target: VMTargetArgs,
  args: string[],
  wanted: number,
): Promise<{ lines: string[]; more: boolean }> {
  const stop = new AbortController();
  const signal = ctx.abortSignal ? AbortSignal.any([ctx.abortSignal, stop.signal]) : stop.signal;
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const lines: string[] = [];
  let rest = '';
  let errors = '';
  let bytes = 0;
  let code: number | undefined;

  try {
    for await (const event of ctx.req.frogbot.vm.exec.run({
      ...target,
      command: [...RG, ...args],
      signal,
    })) {
      if (event.type === 'exit') {
        code = event.code;
        break;
      }

      if (event.type !== 'output') continue;

      if (event.stream === 'stderr') {
        errors += decoder.decode(event.data, { stream: true });
        continue;
      }

      bytes += event.data.byteLength;
      rest += decoder.decode(event.data, { stream: true });

      const parts = rest.split('\n');

      rest = parts.pop() ?? '';
      lines.push(...parts);

      if (lines.length > wanted || bytes > MAX_SEARCH_BYTES) {
        stop.abort();
        break;
      }
    }
  } catch (error) {
    if (!stop.signal.aborted) throw error;
  }

  if (stop.signal.aborted) return { lines: lines.slice(0, wanted), more: true };

  if (rest) lines.push(rest.replace(/\n$/, ''));

  if (code === 127) {
    refuse(
      "ripgrep (`rg`) isn't installed in this VM.",
      'Install it, such as with `apt-get install -y ripgrep`, or search with `bash`.',
    );
  }

  if (code !== undefined && code > 1 && lines.length === 0) {
    refuse(`The search failed: ${errors.trim() || `rg exited ${code}`}.`);
  }

  return { lines: lines.slice(0, wanted), more: lines.length > wanted };
}

function searchSummary(
  calls: ToolSummaryCall<{ pattern: string }, unknown>[],
  verb: string,
): string {
  if (calls.length === 1) {
    return quoted(calls[0]?.input.pattern, (pattern) => `${verb} ${pattern}`, `${verb} files`);
  }

  return `searched ${calls.length} times`;
}

const globInput = z
  .object({
    pattern: z
      .string()
      .min(1)
      .describe('A glob that file paths must match, such as `**/*.ts` or `src/**/*.test.*`.'),
    path: pathField,
    limit: limitField,
  })
  .strict();

/** The `glob` tool: files in the chat's VM whose path matches a glob, sorted by path, through ripgrep. */
export function glob(options: CodingToolOptions = {}): Tool<typeof globInput, GlobResult> {
  const shared = toolOptions('glob', options);

  return {
    slug: 'glob',
    label: { en: 'Find files' },
    summary: ({ calls }) => searchSummary(calls, 'found'),
    description: [
      "Find files in this chat's VM by a glob on their path, such as `**/*.ts`, sorted by path.",
      'Files that `.gitignore` lists and hidden files are left out.',
      'To search inside files, use `grep`.',
    ].join(' '),
    inputSchema: globInput,
    annotations: { readOnlyHint: true, openWorldHint: false },
    ...shared,
    async execute(input, ctx) {
      const limit = input.limit ?? DEFAULT_SEARCH_LIMIT;

      return onChatVM(ctx, async (target) => {
        const { lines, more } = await ripgrep(
          ctx,
          target,
          ['--files', '--sort', 'path', '--glob', input.pattern, '--', input.path ?? '.'],
          limit,
        );

        return { files: lines.map((line) => line.replace(/^\.\//, '')), truncated: more };
      });
    },
    modelOutput(output) {
      if (output.files.length === 0) return { text: 'No files found.' };

      const more = output.truncated
        ? [`[Showing the first ${output.files.length}. Narrow the pattern or path for the rest.]`]
        : [];

      return { text: [...output.files, ...more].join('\n') };
    },
  };
}

const grepInput = z
  .object({
    pattern: z
      .string()
      .min(1)
      .describe('A regular expression, in ripgrep syntax, or exact text with `literal: true`.'),
    path: pathField.describe(
      "The file or directory to search. Defaults to the VM's working directory.",
    ),
    include: z
      .string()
      .min(1)
      .optional()
      .describe('Only files whose path matches this glob, such as `*.ts` or `*.{ts,tsx}`.'),
    literal: z.boolean().optional().describe('Match `pattern` as exact text. Defaults to false.'),
    caseSensitive: z.boolean().optional().describe('Match case exactly. Defaults to true.'),
    limit: limitField.describe(
      `The most matching lines to return. Defaults to ${DEFAULT_SEARCH_LIMIT}.`,
    ),
  })
  .strict();

type GrepInput = z.output<typeof grepInput>;

function grepArgs(input: GrepInput): string[] {
  return [
    '--line-number',
    '--with-filename',
    '--no-heading',
    '--null',
    '--color',
    'never',
    '--sort',
    'path',
    '--max-columns',
    String(MAX_MATCH_COLUMNS),
    '--max-columns-preview',
    ...(input.literal ? ['--fixed-strings'] : []),
    ...(input.caseSensitive === false ? ['--ignore-case'] : []),
    ...(input.include ? ['--glob', input.include] : []),
    '-e',
    input.pattern,
    '--',
    input.path ?? '.',
  ];
}

function matchOf(line: string): GrepMatch | undefined {
  const nul = line.indexOf('\0');

  if (nul === -1) return undefined;

  const rest = line.slice(nul + 1);
  const colon = rest.indexOf(':');
  const number = Number(rest.slice(0, colon));

  if (colon === -1 || !Number.isInteger(number)) return undefined;

  return {
    path: line.slice(0, nul).replace(/^\.\//, ''),
    line: number,
    text: rest.slice(colon + 1),
  };
}

/** The `grep` tool: lines in files in the chat's VM that match a pattern, with their path and line number, through ripgrep. */
export function grep(options: CodingToolOptions = {}): Tool<typeof grepInput, GrepResult> {
  const shared = toolOptions('grep', options);

  return {
    slug: 'grep',
    label: { en: 'Search files' },
    summary: ({ calls }) => searchSummary(calls, 'searched for'),
    description: [
      "Search the contents of files in this chat's VM with ripgrep, and return each matching line with its path and line number.",
      '`pattern` is a regular expression unless `literal` is true. Narrow it with `path` and `include`.',
      'Files that `.gitignore` lists and hidden files are left out.',
    ].join(' '),
    inputSchema: grepInput,
    annotations: { readOnlyHint: true, openWorldHint: false },
    ...shared,
    async execute(input, ctx) {
      const limit = input.limit ?? DEFAULT_SEARCH_LIMIT;

      return onChatVM(ctx, async (target) => {
        const { lines, more } = await ripgrep(ctx, target, grepArgs(input), limit);

        return {
          matches: lines.flatMap((line) => matchOf(line) ?? []),
          truncated: more,
        };
      });
    },
    modelOutput(output) {
      if (output.matches.length === 0) return { text: 'No matches found.' };

      const text: string[] = [];
      let current: string | undefined;

      for (const match of output.matches) {
        if (match.path !== current) {
          if (current !== undefined) text.push('');

          current = match.path;
          text.push(`${match.path}:`);
        }

        text.push(`  ${match.line}: ${match.text}`);
      }

      if (output.truncated) {
        text.push(
          '',
          `[Showing the first ${output.matches.length} matches. Narrow the pattern, path or include for the rest.]`,
        );
      }

      return { text: text.join('\n') };
    },
  };
}
