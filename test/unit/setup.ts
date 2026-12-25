import { afterAll, vi } from 'vitest';

vi.resetModules();

const { env } = process;
const variables = { ...env };

afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();

  process.env = env;

  for (const name of Object.keys(env)) {
    if (!(name in variables)) delete env[name];
  }

  Object.assign(env, variables);
});
