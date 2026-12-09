import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';

const DEV_TSCONFIG = '.frogbot/dev.tsconfig.json';

const toPosix = (path: string) => path.replaceAll('\\', '/');

function readDependencies(cwd: string): string[] {
  try {
    const manifest = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));

    return Object.keys({ ...manifest.dependencies, ...manifest.devDependencies });
  } catch {
    return [];
  }
}

function usesTypeScriptSources(cwd: string): boolean {
  const appRequire = createRequire(join(cwd, 'package.json'));

  return readDependencies(cwd)
    .filter((name) => name === 'frogbot' || name.startsWith('@frogbotai/'))
    .some((name) => {
      try {
        return /\.[cm]?tsx?$/.test(appRequire.resolve(name));
      } catch {
        return false;
      }
    });
}

/**
 * Writes `.frogbot/dev.tsconfig.json` when the app runs on FrogBot's workspace TypeScript sources:
 * the app's tsconfig with NodeNext resolution, the only mode in which Turbopack resolves a `.js`
 * import to its `.ts` file, as TypeScript does. Returns its path from `cwd`, or `undefined` when the
 * app uses published packages or has no tsconfig.
 */
export function writeDevTsconfig(base = 'tsconfig.json', cwd = process.cwd()): string | undefined {
  if (!existsSync(join(cwd, base)) || !usesTypeScriptSources(cwd)) return undefined;

  const file = join(cwd, DEV_TSCONFIG);
  const dir = join(file, '..');

  mkdirSync(dir, { recursive: true });

  writeFileSync(
    file,
    `${JSON.stringify(
      {
        extends: toPosix(relative(dir, join(cwd, base))),
        compilerOptions: { module: 'NodeNext', moduleResolution: 'NodeNext' },
      },
      null,
      2,
    )}\n`,
  );

  return DEV_TSCONFIG;
}
