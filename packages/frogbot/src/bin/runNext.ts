import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { LOCAL_SIGN_IN_ENV } from '../auth/localSignInEnv.js';

const NEXT_CONFIG_FILES = [
  'next.config.ts',
  'next.config.mjs',
  'next.config.js',
  'next.config.cjs',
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

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

function devHosts(args: string[]): string[] {
  return args.flatMap((arg, index) => {
    if (arg === '-H' || arg === '--hostname') return [args[index + 1] ?? ''];
    if (arg.startsWith('--hostname=')) return [arg.slice('--hostname='.length)];
    if (arg.startsWith('-H') && arg.length > 2) return [arg.slice(2)];

    return [];
  });
}

/**
 * The arguments and local sign-in flag for a `next` child. `next dev` listens on 127.0.0.1 unless
 * the command names a host; local sign-in stays on only while every host it names is loopback, since
 * request headers can't prove a request came from this computer.
 */
export function nextLaunch(
  command: 'dev' | 'start',
  args: string[],
): { args: string[]; localSignIn: boolean } {
  if (command !== 'dev') return { args, localSignIn: false };

  const hosts = devHosts(args);

  if (hosts.length === 0) return { args: [...args, '-H', '127.0.0.1'], localSignIn: true };

  return { args, localSignIn: hosts.every((host) => LOOPBACK_HOSTS.has(host)) };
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

  const launch = nextLaunch(command, args);
  const nextArgs = [nextBin, command, ...launch.args];
  const env = { ...process.env, [LOCAL_SIGN_IN_ENV]: launch.localSignIn ? '1' : '0' };

  if (process.platform !== 'win32') {
    process.execve?.(process.execPath, [process.execPath, ...nextArgs], env);
  }

  const child = spawn(process.execPath, nextArgs, { cwd, stdio: 'inherit', env });

  process.on('SIGINT', () => child.kill('SIGINT'));
  process.on('SIGTERM', () => child.kill('SIGTERM'));

  child.on('exit', (code) => {
    process.exit(code ?? 0);
  });
}
