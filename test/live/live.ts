import { readFileSync } from 'node:fs';

import { describe, it } from 'vitest';

export function missingKeys(keys: readonly string[]): string[] {
  return keys.filter((key) => !process.env[key]);
}

export type LiveMode = 'run' | 'skip' | 'fail';

/** How a live suite with `keys` registers: run it, skip it, or, under `E2E_REQUIRE_KEYS=1`, fail it. */
export function liveMode(keys: readonly string[]): { mode: LiveMode; missing: string[] } {
  const missing = missingKeys(keys);

  if (process.env.RUN_E2E !== '1') return { mode: 'skip', missing };

  if (missing.length === 0) return { mode: 'run', missing };

  return { mode: process.env.E2E_REQUIRE_KEYS === '1' ? 'fail' : 'skip', missing };
}

export function describeLive(
  name: string,
  { keys }: { keys: readonly string[] },
  fn: () => void,
): void {
  const { mode, missing } = liveMode(keys);
  const list = missing.join(', ');

  if (mode === 'run') {
    describe(name, fn);

    return;
  }

  if (mode === 'fail') {
    describe(name, () => {
      it(`missing ${list}`, () => {
        throw new Error(`E2E_REQUIRE_KEYS=1 and ${list} not set`);
      });
    });

    return;
  }

  describe.skip(
    missing.length > 0 && process.env.RUN_E2E === '1' ? `${name} (missing ${list})` : name,
    fn,
  );
}

export type LiveFixture = 'agreement.pdf' | 'receipt.png' | 'shapes.png' | 'speech.wav';

const MEDIA_TYPES: Record<LiveFixture, string> = {
  'agreement.pdf': 'application/pdf',
  'receipt.png': 'image/png',
  'shapes.png': 'image/png',
  'speech.wav': 'audio/wav',
};

export function readFixture(name: LiveFixture): Buffer {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
}

export function fixtureBase64(name: LiveFixture): string {
  return readFixture(name).toString('base64');
}

export function fixtureDataUrl(name: LiveFixture): string {
  return `data:${MEDIA_TYPES[name]};base64,${fixtureBase64(name)}`;
}

export function fixtureFile(name: LiveFixture): File {
  return new File([new Uint8Array(readFixture(name))], name, { type: MEDIA_TYPES[name] });
}

export const FIXTURE_FACTS = {
  receiptTotal: /42\.17/,
  cafeName: /frogbot/i,
  circleColor: /red/i,
  squareColor: /blue/i,
  renewalCode: /LILYPAD-7731/,
  speech: /brown frog/i,
} as const;
