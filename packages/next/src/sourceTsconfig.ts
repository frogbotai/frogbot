import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';

const SOURCE_TSCONFIG = '.frogbot/source.tsconfig.json';

const UI_ENTRY = createRequire(import.meta.url).resolve('@frogbotai/ui');

const toPosix = (path: string) => path.replaceAll('\\', '/');

type SourceTsconfigArgs = { base?: string; cwd?: string; uiEntry?: string };

/**
 * Writes `.frogbot/source.tsconfig.json` when the app runs on FrogBot's workspace TypeScript sources:
 * the app's tsconfig with NodeNext resolution, the only mode in which Turbopack resolves a `.js`
 * import to its `.ts` file, as TypeScript does. It is for resolving, not for type-checking: NodeNext
 * rejects the app's own extensionless imports. Returns its path from `cwd`, or `undefined` when the
 * app uses published packages or has no tsconfig.
 */
export function writeSourceTsconfig({
  base = 'tsconfig.json',
  cwd = process.cwd(),
  uiEntry = UI_ENTRY,
}: SourceTsconfigArgs = {}): string | undefined {
  if (!/\.tsx?$/.test(uiEntry) || !existsSync(join(cwd, base))) return undefined;

  const file = join(cwd, SOURCE_TSCONFIG);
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

  return SOURCE_TSCONFIG;
}
