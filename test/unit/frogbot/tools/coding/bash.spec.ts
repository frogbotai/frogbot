import { describe, expect, it } from 'vitest';

import {
  bash,
  bashKill,
  bashOutput,
} from '../../../../../packages/frogbot/src/tools/coding/bash.js';
import { cleanOutput, cutOutput } from '../../../../../packages/frogbot/src/tools/coding/cut.js';
import { codingTools } from '../../../../../packages/frogbot/src/tools/coding/index.js';
import { Collected, KEPT_BYTES } from '../../../../../packages/frogbot/src/tools/coding/log.js';

const i18n = {} as never;

function summary(tool: { summary?: unknown }, calls: unknown[]): string {
  return (tool.summary as (args: unknown) => string)({ calls, i18n, t: (key: string) => key });
}

describe('cleanOutput', () => {
  it('drops colours and the lines a progress bar overwrote', () => {
    expect(cleanOutput('\u001b[1;31mred\u001b[0m\r\n0%\r40%\r100%\nok')).toBe('red\n100%\nok');
  });
});

describe('cutOutput', () => {
  const limits = { lines: 10, bytes: 1_000 };

  it('leaves output within both limits alone', () => {
    expect(cutOutput('a\nb\n', { limits })).toEqual({ text: 'a\nb\n', truncated: false });
  });

  it('keeps the first and last half of the lines, naming where the rest is', () => {
    const text = Array.from({ length: 100 }, (_, index) => `line ${index + 1}`).join('\n');
    const cut = cutOutput(text, { limits, where: '/tmp/log' });

    expect(cut.truncated).toBe(true);
    expect(cut.text.split('\n')).toEqual([
      'line 1',
      'line 2',
      'line 3',
      'line 4',
      'line 5',
      '[… showing lines 1-5 and 96-100 of 100; full output in /tmp/log …]',
      'line 96',
      'line 97',
      'line 98',
      'line 99',
      'line 100',
    ]);
  });

  it('keeps the start and end of one line too long for the bytes, without splitting a character', () => {
    const line = `start${'é'.repeat(2_000)}end`;
    const { text } = cutOutput(line, { limits });
    const [head, marker, tail] = text.split('\n');

    expect(head.startsWith('start')).toBe(true);
    expect(tail.endsWith('end')).toBe(true);
    expect(marker).toContain('full output not saved');
    expect(text).not.toContain('\uFFFD');
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(1_000 + Buffer.byteLength(`\n${marker}\n`));
  });
});

describe('bash tools', () => {
  it('say what ran in the folded line, naming a failure', () => {
    const tool = bash();

    expect(summary(tool, [{ input: { command: 'pnpm test' }, output: { exit: 0 } }])).toBe(
      'ran “pnpm test”',
    );
    expect(summary(tool, [{ input: { command: 'pnpm test' }, output: { exit: 2 } }])).toBe(
      'ran “pnpm test”, exit 2',
    );
    expect(
      summary(tool, [{ input: { command: 'pnpm build' }, output: { exit: 124, timeout: true } }]),
    ).toBe('ran “pnpm build”, timed out');
    expect(
      summary(tool, [
        { input: { command: 'a' }, output: { exit: 0 } },
        { input: { command: 'b' }, output: { exit: 1 } },
        { input: { command: 'c' }, output: { shellId: 'bash-1' } },
      ]),
    ).toBe('ran 3 commands, 1 failed');
    expect(summary(bashOutput(), [{ input: {} }])).toBe('checked a background command');
    expect(summary(bashKill(), [{ input: {} }, { input: {} }])).toBe(
      'stopped 2 background commands',
    );
  });

  it('show the model the exit before the output, and how to follow a background command', () => {
    const tool = bash();

    expect(tool.modelOutput!({ output: '', truncated: false, exit: 1 }).text).toBe(
      'Exit code 1.\n(no output)',
    );
    expect(tool.modelOutput!({ shellId: 'bash-7' }).text).toContain('bash_output');
  });

  it('take approval and access, and refuse other options', () => {
    const access = () => true;
    const tools = codingTools({ approval: 'ask', access });

    expect(tools.map((tool) => [tool.approval, tool.access])).toEqual([
      ['ask', access],
      ['ask', access],
      ['ask', access],
    ]);
    expect(() => bash({ timeout: 5 } as never)).toThrow(
      '[frogbot] bash: unknown option `timeout`.',
    );
    expect(() => bash({ approval: 'maybe' } as never)).toThrow();
  });
});

describe('cleanOutput at the end of a progress bar', () => {
  it('keeps the last state of a progress bar that ends with \\r, as a terminal shows it', () => {
    expect(cleanOutput('downloading 10%\rdownloading 50%\r')).toBe('downloading 50%');
  });
});

describe('Collected', () => {
  it('keeps only the head and the last KEPT_BYTES of one chunk far larger than both', () => {
    const collected = new Collected();
    const big = new Uint8Array(5 * KEPT_BYTES).fill(0x61);

    big.set(new TextEncoder().encode('\nend'), big.byteLength - 4);
    collected.add(big);

    expect(collected.held).toBe(2 * KEPT_BYTES);
    expect(collected.cut(undefined).text.endsWith('\nend')).toBe(true);
  });
});
