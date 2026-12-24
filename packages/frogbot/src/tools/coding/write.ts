import { posix } from 'node:path';

import { z } from 'zod';

import { bare } from '../summary.js';
import type { Tool, ToolSummaryCall } from '../types.js';
import { oneAtATime, plainFileErrors, refuse, refuseLinks } from './files.js';
import { type CodingToolOptions, toolOptions } from './options.js';
import { chatVMId, onChatVM } from './vm.js';

export type WriteResult = { path: string; created: boolean; bytes: number };

export const encoder = new TextEncoder();

const writeInput = z
  .object({
    path: z
      .string()
      .min(1)
      .describe("The file, absolute or relative to the VM's working directory."),
    content: z.string().describe('The whole new content of the file.'),
  })
  .strict();

/** "edited app.ts", or "edited 2 files". */
export function summaryOf(
  verb: string,
  calls: ToolSummaryCall<{ path: string }, unknown>[],
): string {
  const paths = new Set(calls.map(({ input }) => input.path));

  if (paths.size === 1) {
    return bare(calls[0]?.input.path, (path) => `${verb} ${path}`, `${verb} a file`);
  }

  return `${verb} ${paths.size} files`;
}

/** One key per file in one VM, for `oneAtATime`. */
export function lockKey(vmId: string, path: string): string {
  return `${vmId}:${posix.normalize(path)}`;
}

/**
 * The `write` tool: writes a whole file in the chat's VM, making its directories. It needs no earlier `read`
 * (898 D4), and refuses a path that is, or goes through, a symlink.
 */
export function write(options: CodingToolOptions = {}): Tool<typeof writeInput, WriteResult> {
  const shared = toolOptions('write', options);

  return {
    slug: 'write',
    label: { en: 'Write file' },
    summary: ({ calls }) => summaryOf('wrote', calls),
    description: [
      "Write a whole file in this chat's VM, replacing it if it exists and making its directories.",
      'To change part of a file, use `edit` instead.',
    ].join(' '),
    inputSchema: writeInput,
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    ...shared,
    async execute(input, ctx) {
      const vmId = await chatVMId(ctx);

      return oneAtATime(lockKey(vmId, input.path), () =>
        onChatVM(ctx, (target) =>
          plainFileErrors(input.path, async () => {
            await refuseLinks(ctx, target, input.path);

            const { files } = ctx.req.frogbot.vm;
            const existing = await files.stat({ ...target, path: input.path });

            if (existing?.type === 'directory') refuse(`'${input.path}' is a directory.`);

            await files.mkdir({ ...target, path: posix.dirname(input.path) });

            const body = encoder.encode(input.content);

            await files.write({ ...target, path: input.path, body });

            return { path: input.path, created: !existing, bytes: body.byteLength };
          }),
        ),
      );
    },
    modelOutput(output) {
      return {
        text: `${output.created ? 'Created' : 'Wrote'} ${output.path} (${output.bytes} bytes).`,
      };
    },
  };
}
