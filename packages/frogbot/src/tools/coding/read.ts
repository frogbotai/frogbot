import { posix } from 'node:path';

import type { ModelMessage } from 'ai';
import { z } from 'zod';

import { logSkipped } from '../../agents/repo/files.js';
import {
  deliveredIn,
  deliveryKey,
  formatNested,
  nestedInstructions,
} from '../../agents/repo/nested.js';
import { saveChatAsset } from '../../chat/saveAsset.js';
import { isFrogBotError } from '../../errors/FrogBotError.js';
import type { VMDirEntry, VMTargetArgs } from '../../vm/types.js';
import { toolCallInfo } from '../callInfo.js';
import { bare } from '../summary.js';
import type { Tool, ToolCtx } from '../types.js';
import { plainFileErrors, readBytes, refuse } from './files.js';
import { type CodingToolOptions, toolOptions } from './options.js';
import { onChatVM } from './vm.js';

/** At most this many lines or directory entries a call, as in OpenCode. */
export const MAX_READ_LINES = 2_000;

/** At most this many bytes of text a call, as in OpenCode. */
export const MAX_READ_BYTES = 50 * 1024;

/** The largest image or PDF `read` shows the model. */
export const MAX_MEDIA_BYTES = 20 * 1024 * 1024;

const MAX_LINE_LENGTH = 2_000;

const SNIFF_BYTES = 8 * 1024;

export type ReadPage = {
  path: string;
  /** The 1-based line or entry the page starts at. */
  offset: number;
  /** More is left: pass `next` as `offset` to read it. */
  truncated: boolean;
  next?: number;
};

export type ReadText = ReadPage & { type: 'text'; lines: string[] };

export type ReadDirectory = ReadPage & { type: 'directory'; entries: string[] };

export type ReadMedia = {
  type: 'media';
  path: string;
  mimeType: string;
  size: number;
  /** The chat asset's file pointer, `asset:<id>`. */
  asset: string;
};

/** A folder's own instructions, shown once per compaction window after a read inside it. */
export type ReadInstructions = { path: string; sha256: string; text: string };

export type ReadResult = (ReadText | ReadDirectory | ReadMedia) & {
  /** The `AGENTS.md` or `CLAUDE.md` of the folders the read went into, nearest last. */
  instructions?: ReadInstructions[];
};

const readInput = z
  .object({
    path: z
      .string()
      .min(1)
      .describe("The file or directory, absolute or relative to the VM's working directory."),
    offset: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe('The 1-based line, or directory entry, to start at. Defaults to 1.'),
    limit: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe(
        `How many lines or entries to read. Defaults to, and is capped at, ${MAX_READ_LINES}.`,
      ),
  })
  .strict();

type ReadInput = z.output<typeof readInput>;

const MEDIA: [string, (bytes: Uint8Array) => boolean][] = [
  ['image/png', (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47],
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/gif', (b) => ascii(b, 0, 4) === 'GIF8'],
  ['image/webp', (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP'],
  ['application/pdf', (b) => ascii(b, 0, 5) === '%PDF-'],
];

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end));
}

function mediaType(bytes: Uint8Array): string | undefined {
  return MEDIA.find(([, matches]) => matches(bytes))?.[0];
}

function pageOf<T>(
  items: T[],
  input: ReadInput,
): { items: T[]; truncated: boolean; next?: number } {
  const offset = input.offset ?? 1;
  const limit = Math.min(input.limit ?? MAX_READ_LINES, MAX_READ_LINES);
  const shown = items.slice(offset - 1, offset - 1 + limit);
  const end = offset - 1 + shown.length;

  return end < items.length
    ? { items: shown, truncated: true, next: end + 1 }
    : { items: shown, truncated: false };
}

function entryName(entry: VMDirEntry): string {
  if (entry.type === 'directory') return `${entry.name}/`;
  if (entry.type === 'symlink') return `${entry.name} -> ${entry.target ?? '?'}`;

  return entry.name;
}

function withinBytes(entries: string[]): string[] {
  let bytes = 0;

  const fit = entries.findIndex((entry, index) => {
    bytes += Buffer.byteLength(entry, 'utf8') + 1;

    return index > 0 && bytes > MAX_READ_BYTES;
  });

  return fit === -1 ? entries : entries.slice(0, fit);
}

async function listing(
  ctx: ToolCtx,
  target: VMTargetArgs,
  input: ReadInput,
): Promise<ReadDirectory> {
  const entries = (await ctx.req.frogbot.vm.files.list({ ...target, path: input.path })).map(
    entryName,
  );

  const offset = input.offset ?? 1;

  if (offset > 1 && offset > entries.length) {
    refuse(`Offset ${offset} is past the end of '${input.path}' (${entries.length} entries).`);
  }

  const page = pageOf(entries, input);
  const shown = withinBytes(page.items);
  const cut = shown.length < page.items.length;
  const next = cut ? offset + shown.length : page.next;

  return {
    type: 'directory',
    path: input.path,
    offset,
    entries: shown,
    truncated: cut || page.truncated,
    ...(next ? { next } : {}),
  };
}

function shownLine(raw: string): string {
  return raw.length > MAX_LINE_LENGTH
    ? `${raw.slice(0, MAX_LINE_LENGTH)}… (line cut to ${MAX_LINE_LENGTH} characters)`
    : raw;
}

const KEPT_LINE_LENGTH = MAX_LINE_LENGTH + 1;

async function* linesOf(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const reader = body.getReader();
  let line = '';
  let length = 0;

  const add = (text: string, from: number, to: number) => {
    length += to - from;

    if (line.length < KEPT_LINE_LENGTH) {
      line += text.slice(from, Math.min(to, from + KEPT_LINE_LENGTH - line.length));
    }
  };

  const finished = () => {
    const whole = length <= KEPT_LINE_LENGTH && line.endsWith('\r') ? line.slice(0, -1) : line;

    line = '';
    length = 0;

    return whole;
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      const text = done ? decoder.decode() : decoder.decode(value, { stream: true });
      let from = 0;

      for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', from)) {
        add(text, from, at);
        yield finished();
        from = at + 1;
      }

      add(text, from, text.length);

      if (done) {
        if (length > 0) yield finished();

        return;
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

async function textPage(ctx: ToolCtx, target: VMTargetArgs, input: ReadInput): Promise<ReadText> {
  const { body } = await ctx.req.frogbot.vm.files.read({
    ...target,
    path: input.path,
    ...(ctx.abortSignal ? { signal: ctx.abortSignal } : {}),
  });

  const offset = input.offset ?? 1;
  const limit = Math.min(input.limit ?? MAX_READ_LINES, MAX_READ_LINES);
  const lines: string[] = [];
  let bytes = 0;
  let seen = 0;
  let full = false;

  for await (const raw of linesOf(body)) {
    seen += 1;

    if (seen < offset) continue;

    const line = shownLine(raw);
    const size = Buffer.byteLength(line, 'utf8') + 1;

    if (lines.length >= limit || (lines.length > 0 && bytes + size > MAX_READ_BYTES)) {
      full = true;
      break;
    }

    lines.push(line);
    bytes += size;
  }

  if (offset > 1 && seen < offset) {
    refuse(`Offset ${offset} is past the end of '${input.path}' (${seen} lines).`);
  }

  return {
    type: 'text',
    path: input.path,
    offset,
    lines,
    truncated: full,
    ...(full ? { next: offset + lines.length } : {}),
  };
}

async function readFile(ctx: ToolCtx, target: VMTargetArgs, input: ReadInput): Promise<ReadResult> {
  let start: Uint8Array;

  try {
    start = await readBytes(ctx, target, input.path, { offset: 0, length: SNIFF_BYTES });
  } catch (error) {
    if (isFrogBotError(error, 'vm.is-a-directory')) return listing(ctx, target, input);

    throw error;
  }

  const mimeType = mediaType(start);

  if (mimeType) {
    const data = await readBytes(ctx, target, input.path, {
      offset: 0,
      length: MAX_MEDIA_BYTES + 1,
    });

    if (data.byteLength > MAX_MEDIA_BYTES) {
      refuse(
        `'${input.path}' is over ${MAX_MEDIA_BYTES} bytes; read shows images and PDFs up to ${MAX_MEDIA_BYTES}.`,
      );
    }

    const asset = await saveChatAsset({
      ctx,
      filename: posix.basename(input.path),
      mimeType,
      data,
    });

    return {
      type: 'media',
      path: input.path,
      mimeType,
      size: data.byteLength,
      asset: asset.pointer,
    };
  }

  if (start.includes(0)) {
    refuse(
      `'${input.path}' is a binary file.`,
      'Inspect it with a command, such as `file` or `xxd | head`.',
    );
  }

  return textPage(ctx, target, input);
}

const steps = new WeakMap<readonly ModelMessage[], Set<string>>();

function sentInStep(messages: readonly ModelMessage[]): Set<string> {
  const sent = steps.get(messages) ?? deliveredIn(messages);

  steps.set(messages, sent);

  return sent;
}

async function withInstructions(
  ctx: ToolCtx,
  target: VMTargetArgs,
  output: ReadResult,
): Promise<ReadResult> {
  const call = toolCallInfo(ctx);

  if (!call?.repoContext) return output;

  try {
    const sent = sentInStep(call.messages);
    const found = await nestedInstructions({
      req: ctx.req,
      vmId: target.id,
      path: output.path,
      overrideAccess: ctx.overrideAccess,
      directory: output.type === 'directory',
      delivered: sent,
    });

    const instructions = found.filter((file) => !sent.has(deliveryKey(file)));

    for (const file of instructions) sent.add(deliveryKey(file));

    return instructions.length === 0 ? output : { ...output, instructions };
  } catch (error) {
    logSkipped(ctx.req, `instructions near '${output.path}'`, error);

    return output;
  }
}

function bodyOf(output: ReadResult): string {
  if (output.type === 'media') {
    return `Read ${output.mimeType === 'application/pdf' ? 'PDF' : 'image'} ${output.path} (${output.size} bytes).`;
  }

  const items = output.type === 'text' ? output.lines : output.entries;
  const noun = output.type === 'text' ? 'lines' : 'entries';
  const what = output.type === 'text' ? 'file' : 'directory';
  const last = output.offset + items.length - 1;
  const head =
    items.length === 0
      ? `Read ${what} ${output.path}, 0 ${noun}.`
      : `Read ${what} ${output.path}, ${noun} ${output.offset}-${last}.`;

  const body =
    output.type === 'text'
      ? output.lines.map((line, index) => `${output.offset + index}: ${line}`)
      : output.entries;

  const more = output.next ? [`[More left: call again with offset: ${output.next}]`] : [];

  return [head, ...body, ...more].join('\n');
}

function textOf(output: ReadResult): string {
  return [bodyOf(output), ...(output.instructions ?? []).map(formatNested)].join('\n\n');
}

/**
 * The `read` tool: a page of a text file with line numbers, a directory's entries, or an image or PDF up to 20 MiB,
 * saved as a chat asset the model sees. A binary file is refused.
 */
export function read(options: CodingToolOptions = {}): Tool<typeof readInput, ReadResult> {
  const shared = toolOptions('read', options);

  return {
    slug: 'read',
    label: { en: 'Read file' },
    summary: ({ calls }) =>
      calls.length === 1
        ? bare(calls[0]?.input.path, (path) => `read ${path}`, 'read a file')
        : `read ${calls.length} files`,
    description: [
      "Read a file or directory in this chat's VM.",
      'Text comes back as numbered lines, `<line>: <text>`; the number is not part of the file, so leave it out of `edit`.',
      `Reads up to ${MAX_READ_LINES} lines or ${MAX_READ_BYTES / 1024} KiB at a time: use \`offset\` and \`limit\` for the rest, and \`grep\` to find a spot in a large file.`,
      'Images and PDFs are shown to you directly. Binary files are refused.',
    ].join(' '),
    inputSchema: readInput,
    annotations: { readOnlyHint: true, openWorldHint: false },
    maxOutput: false,
    ...shared,
    async execute(input, ctx) {
      return onChatVM(ctx, async (target) =>
        withInstructions(
          ctx,
          target,
          await plainFileErrors(input.path, () => readFile(ctx, target, input)),
        ),
      );
    },
    modelOutput(output) {
      return {
        text: textOf(output),
        ...(output.type === 'media' ? { files: [output.asset] } : {}),
      };
    },
  };
}
