import type { VMErrorCode } from '../errors/catalog.js';
import { isFrogBotError } from '../errors/isFrogBotError.js';

export function fail(name: string, message: string): never {
  throw new Error(`[testVMAdapter] ${name}: ${message}`);
}

export function check(name: string, condition: boolean, message: string): void {
  if (!condition) fail(name, message);
}

export async function expectCode(name: string, code: VMErrorCode, run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    if (isFrogBotError(error, code)) return;

    fail(name, `expected FrogBotError '${code}', got ${String(error)}`);
  }

  fail(name, `expected FrogBotError '${code}', but the call succeeded`);
}
