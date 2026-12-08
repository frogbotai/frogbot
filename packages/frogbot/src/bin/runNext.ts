import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const NEXT_CONFIG_FILES = [
  'next.config.ts',
  'next.config.mjs',
  'next.config.js',
  'next.config.cjs',
];

const BUNDLER_FLAGS = ['--webpack', '--turbopack', '--turbo'];

const BUNDLER_ENV = [
  'TURBOPACK',
  'IS_TURBOPACK_TEST',
  'IS_WEBPACK_TEST',
  'NEXT_RSPACK',
  'NEXT_TEST_USE_RSPACK',
];

export function findNextConfig(cwd: string): string | null {
  for (const file of NEXT_CONFIG_FILES) {
    const candidate = path.join(cwd, file);
    if (existsSync(candidate)) return candidate;
  }

  return null;
}

export function canResolveFromProject(cwd: string, specifier: string): boolean {
  try {
    const require = createRequire(path.join(cwd, 'package.json'));
    require.resolve(specifier);

    return true;
  } catch {
    return false;
  }
}

export function resolveNextBin(cwd: string): string {
  const require = createRequire(path.join(cwd, 'package.json'));

  return require.resolve('next/dist/bin/next');
}

/**
 * The `next dev` arguments, with `--webpack` first unless they or `env` (the environment Next.js
 * will start with) already pick a bundler, as Next.js reads them. Turbopack can't resolve the `.js`
 * imports of FrogBot's workspace packages, which export TypeScript source, so every admin page would
 * answer 500; `--turbopack` or `TURBOPACK=1` still opts in.
 */
export function nextDevArgs(args: string[], env: Record<string, string | undefined>): string[] {
  const picked =
    args.some((arg) => BUNDLER_FLAGS.includes(arg)) || BUNDLER_ENV.some((name) => env[name]);

  return picked ? args : ['--webpack', ...args];
}

export function runNext(command: 'dev' | 'start', args: string[] = []): void {
  const cwd = process.cwd();

  const configFile = findNextConfig(cwd);
  if (!configFile) {
    console.error(
      `[frogbot] no next.config.{ts,mjs,js,cjs} found in ${cwd}. ` +
        `\`frogbot ${command}\` runs your Next.js app — create one with \`npm create frogbot-app\` or add a next.config.mjs.`,
    );

    process.exit(1);
  }

  if (path.basename(configFile) === 'next.config.ts' && !canResolveFromProject(cwd, 'typescript')) {
    console.error(
      `[frogbot] ${configFile} requires TypeScript at runtime, but \`typescript\` is not installed. ` +
        `Rename it to next.config.mjs, or add \`typescript\` to your dependencies.`,
    );

    process.exit(1);
  }

  let nextBin: string;
  try {
    nextBin = resolveNextBin(cwd);
  } catch {
    console.error(
      '[frogbot] could not resolve `next` from this project. Install it: pnpm add next',
    );

    process.exit(1);
  }

  const nextArgs = command === 'dev' ? nextDevArgs(args, process.env) : args;

  if (nextArgs !== args) {
    console.log(
      "[frogbot] Using webpack (Turbopack can't resolve FrogBot's workspace sources yet).",
    );
  }

  const child = spawn(process.execPath, [nextBin, command, ...nextArgs], {
    cwd,
    stdio: 'inherit',
    env: process.env,
  });

  process.on('SIGINT', () => child.kill('SIGINT'));
  process.on('SIGTERM', () => child.kill('SIGTERM'));

  child.on('exit', (code) => {
    process.exit(code ?? 0);
  });
}
