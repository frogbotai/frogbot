import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';

import { parseTsconfig } from 'get-tsconfig';

const toPosix = (path: string) => path.replaceAll('\\', '/');

const generatedTypes = (entry: string) => /^(?:\.\/)?(?:\.next|\.frogbot\/builds)\//.test(entry);

/**
 * Writes `<distDir>.tsconfig.json` beside the build folder: the app's tsconfig, with only this build's
 * generated types included, so a build never type-checks against the other build folder's routes.
 * Returns its path from `cwd`, or `undefined` when the app has no tsconfig to extend.
 */
export function writeSlotTsconfig(
  distDir: string,
  base = 'tsconfig.json',
  cwd = process.cwd(),
): string | undefined {
  const root = join(cwd, base);

  if (!existsSync(root)) return undefined;

  const { include = ['**/*'] } = parseTsconfig(root);
  const dir = join(cwd, dirname(distDir));
  const slot = basename(distDir);
  const file = join(dir, `${slot}.tsconfig.json`);
  const fromFile = (entry: string) =>
    isAbsolute(entry) ? entry : toPosix(relative(dir, join(dirname(root), entry)));

  const tsconfig = {
    extends: toPosix(relative(dir, root)),
    include: [
      ...include.filter((entry) => !generatedTypes(entry)).map(fromFile),
      `${slot}/types/**/*.ts`,
      `${slot}/dev/types/**/*.ts`,
    ],
  };

  mkdirSync(dir, { recursive: true });
  writeFileSync(file, `${JSON.stringify(tsconfig, null, 2)}\n`);

  return toPosix(relative(cwd, file));
}
