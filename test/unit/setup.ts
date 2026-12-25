import { afterAll, vi } from 'vitest';

vi.resetModules();

const { env } = process;
const variables = { ...env };

afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();

  for (const prototype of [Array.prototype, String.prototype]) {
    for (const name of Object.keys(prototype)) {
      Object.defineProperty(prototype, name, { enumerable: false });
    }
  }

  process.env = env;

  for (const name of Object.keys(env)) {
    if (!(name in variables)) delete env[name];
  }

  Object.assign(env, variables);
});
