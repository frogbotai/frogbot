import { createHash } from 'node:crypto';

import { z } from 'zod';

import { isFrogBotError } from '../../errors/isFrogBotError.js';
import type { VMTargetArgs } from '../../vm/types.js';
import type { Tool, ToolCtx } from '../types.js';
import { oneAtATime, plainFileErrors, readBytes, refuse, refuseLinks } from './files.js';
import { closestLines, findMatches } from './match.js';
import { type CodingToolOptions, toolOptions } from './options.js';
import { chatVMId, onChatVM } from './vm.js';
import { encoder, summaryOf } from './write.js';

export type EditResult = { path: string; replacements: number };

const editInput = z
  .object({
    path: z
      .string()
      .min(1)
      .describe("The file, absolute or relative to the VM's working directory."),
    oldString: z
      .string()
      .min(1)
      .describe('The text to replace, without the line numbers `read` shows. It must match once.'),
    newString: z.string().describe('The text to put in its place.'),
    replaceAll: z
      .boolean()
      .optional()
      .describe(
        'Replace every match of `oldString`, such as to rename a variable. Defaults to false.',
      ),
  })
  .strict();

type EditInput = z.output<typeof editInput>;

const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

function utf8(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

function lineNumbers(text: string, matches: { start: number }[]): string {
  const shown = matches.slice(0, 10).map(({ start }) => text.slice(0, start).split('\n').length);

  return `${shown.join(', ')}${matches.length > shown.length ? ', …' : ''}`;
}

function notFound(input: EditInput, text: string): never {
  const near = closestLines(text, input.oldString);

  refuse(
    `\`oldString\` is not in ${input.path}. It must match the file's text, including indentation.${
      near ? `\nThe closest lines are:\n${near}` : ''
    }`,
    'Read the file again and copy the text exactly, without the line numbers.',
  );
}

async function applyEdit(
  ctx: ToolCtx,
  target: VMTargetArgs,
  input: EditInput,
): Promise<EditResult> {
  await refuseLinks(ctx, target, input.path);

  const bytes = await readBytes(ctx, target, input.path);

  if (bytes.subarray(0, 8 * 1024).includes(0)) refuse(`'${input.path}' is a binary file.`);

  const text = utf8(bytes);

  if (text === undefined) {
    refuse(
      `'${input.path}' is not UTF-8 text, and an edit would change bytes it doesn't touch.`,
      'Change it with `bash`, such as with `sed` or `iconv`.',
    );
  }

  const ending = text.includes('\r\n') ? '\r\n' : '\n';
  const toFile = (value: string) => value.replace(/\r\n/g, '\n').replace(/\n/g, ending);
  const oldString = toFile(input.oldString);
  const newString = toFile(input.newString);

  if (oldString === newString) {
    refuse('`oldString` and `newString` are the same: nothing to change.');
  }

  const matches = findMatches(text, oldString);

  if (matches.length === 0) notFound(input, text);

  if (matches.length > 1 && !input.replaceAll) {
    refuse(
      `\`oldString\` matches ${matches.length} places in ${input.path}, at lines ${lineNumbers(text, matches)}, and it must match one.`,
      'Add the lines around it to make it unique, or set `replaceAll: true` to change every one.',
    );
  }

  const chosen = input.replaceAll ? matches : matches.slice(0, 1);
  const next = [...chosen]

    .reverse()
    .reduce(
      (current, { end, start }) => current.slice(0, start) + newString + current.slice(end),
      text,
    );

  ctx.abortSignal?.throwIfAborted();

  try {
    await ctx.req.frogbot.vm.files.write({
      ...target,
      path: input.path,
      body: encoder.encode(next),
      ifHash: sha256(bytes),
    });
  } catch (error) {
    if (isFrogBotError(error, 'vm.conflict')) {
      refuse(
        `${input.path} changed while it was being edited.`,
        'Read it again, then retry the edit.',
      );
    }

    throw error;
  }

  return { path: input.path, replacements: chosen.length };
}

/**
 * The `edit` tool: replaces text in a file in the chat's VM. It matches exactly, then with quotes and dashes
 * normalised, then ignoring trailing whitespace, and keeps the file's line endings. A missing or ambiguous match is
 * refused with the closest lines. It needs no earlier `read` (898 D4), and writes only if the file is unchanged
 * since its own read.
 */
export function edit(options: CodingToolOptions = {}): Tool<typeof editInput, EditResult> {
  const shared = toolOptions('edit', options);

  return {
    slug: 'edit',
    component: '@frogbotai/ui/chat#EditToolRender',
    label: { en: 'Edit file' },
    summary: ({ calls }) => summaryOf('edited', calls),
    description: [
      "Replace text in a file in this chat's VM.",
      '`oldString` must match the file once, with its indentation, and without the line numbers `read` shows;',
      'add surrounding lines to make it unique, or set `replaceAll` to change every match.',
      'To write a new file, use `write`.',
    ].join(' '),
    inputSchema: editInput,
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    ...shared,
    async execute(input, ctx) {
      const vmId = await chatVMId(ctx);

      return oneAtATime(vmId, ctx.abortSignal, () =>
        onChatVM(ctx, (target) => plainFileErrors(input.path, () => applyEdit(ctx, target, input))),
      );
    },
    modelOutput(output) {
      const times =
        output.replacements === 1 ? '1 replacement' : `${output.replacements} replacements`;

      return { text: `Edited ${output.path} (${times}).` };
    },
  };
}
