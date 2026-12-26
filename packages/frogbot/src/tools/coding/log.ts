import type { VMTargetArgs } from '../../vm/types.js';
import type { ToolCtx } from '../types.js';
import { cleanOutput, cutApart, type CutOutput, cutOutput } from './cut.js';

/** How much of a foreground command's output stays in memory: this much of its start, and as much of its end. */
export const KEPT_BYTES = 1024 * 1024;

const LOG_DIR = '/tmp/frogbot/bash';

const encoder = new TextEncoder();

/** The marker shown where the VM dropped output before it was read. */
export function lostLine(from: number, to: number): string {
  return `\n[output from byte ${from} to ${to} was lost]\n`;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let at = 0;

  for (const part of parts) {
    all.set(part, at);
    at += part.byteLength;
  }

  return all;
}

function decoded(data: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(data);
}

function fromCharStart(data: Uint8Array): Uint8Array {
  let start = 0;

  while (start < data.byteLength && (data[start] & 0b1100_0000) === 0b1000_0000) start += 1;

  return data.subarray(start);
}

/** A command's output as it arrives: its first and last `KEPT_BYTES`, and how many bytes and lines it had. */
export class Collected {
  private readonly head: Uint8Array[] = [];
  private tail: Uint8Array[] = [];
  private headBytes = 0;
  private tailBytes = 0;
  private bytes = 0;
  private newlines = 0;
  private last = 0x0a;

  add(data: Uint8Array): void {
    if (data.byteLength === 0) return;

    this.bytes += data.byteLength;
    this.last = data[data.byteLength - 1];

    for (const byte of data) if (byte === 0x0a) this.newlines += 1;

    const toHead = Math.min(KEPT_BYTES - this.headBytes, data.byteLength);

    if (toHead > 0) {
      this.head.push(data.slice(0, toHead));
      this.headBytes += toHead;
    }

    if (toHead === data.byteLength) return;

    const rest = data.subarray(Math.max(toHead, data.byteLength - KEPT_BYTES));

    this.tail.push(rest.slice());
    this.tailBytes += rest.byteLength;

    while (this.tailBytes - this.tail[0].byteLength >= KEPT_BYTES) {
      this.tailBytes -= this.tail[0].byteLength;
      this.tail.shift();
    }
  }

  /** How many bytes of the output are held in memory. */
  get held(): number {
    return this.headBytes + this.tailBytes;
  }

  lost(from: number, to: number): void {
    this.add(encoder.encode(lostLine(from, to)));
  }

  /** The whole output, cleaned, when every byte of it is still held. */
  whole(): string | undefined {
    if (this.headBytes + this.tailBytes < this.bytes) return undefined;

    return cleanOutput(decoded(concat([...this.head, ...this.tail])));
  }

  /** The output cut to what the model sees, naming `where` the full log is. */
  cut(where: string | undefined): CutOutput {
    const text = this.whole();

    if (text !== undefined) return cutOutput(text, where ? { where } : {});

    const tail = concat(this.tail);

    return cutApart(
      {
        head: cleanOutput(decoded(concat(this.head))),
        tail: cleanOutput(decoded(fromCharStart(tail.subarray(tail.byteLength - KEPT_BYTES)))),
        count: this.newlines + (this.last === 0x0a ? 0 : 1),
      },
      where ? { where } : {},
    );
  }
}

function sessionOutput(
  ctx: ToolCtx,
  target: VMTargetArgs,
  execId: string,
): ReadableStream<Uint8Array> {
  let after = 0;
  let done = false;

  return new ReadableStream({
    async pull(controller) {
      while (!done) {
        const page = await ctx.req.frogbot.vm.exec.read({ ...target, execId, after });
        const moved = page.next !== after;

        if (page.lost) controller.enqueue(encoder.encode(lostLine(page.lost.from, page.lost.to)));

        for (const chunk of page.chunks) controller.enqueue(chunk.data);

        after = page.next;
        done = Boolean(page.exit) || !moved;

        if (page.chunks.length > 0 || page.lost) break;
      }

      if (done) controller.close();
    },
  });
}

/** Streams an ended exec session's whole output into a log file in the VM, and returns its path. */
export async function saveLog(
  ctx: ToolCtx,
  target: VMTargetArgs,
  execId: string,
): Promise<string | undefined> {
  const path = `${LOG_DIR}/${execId}.log`;

  try {
    await ctx.req.frogbot.vm.files.mkdir({ ...target, path: LOG_DIR });

    await ctx.req.frogbot.vm.files.write({
      ...target,
      path,
      body: sessionOutput(ctx, target, execId),
    });

    return path;
  } catch {
    return undefined;
  }
}
