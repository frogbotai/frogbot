import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';

import { parseTsconfig } from 'get-tsconfig';

const toPosix = (path: string) => path.replaceAll('\\', '/');

const generatedTypes = /^(?:\.next|\.frogbot\/builds)\//;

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

  const { files, include } = parseTsconfig(root);
  const folder = dirname(root);
  const dir = join(cwd, dirname(distDir));
  const slot = basename(distDir);
  const file = join(dir, `${slot}.tsconfig.json`);

  const own = (include ?? (files ? [] : ['**/*']))
    .map((entry) => resolve(folder, entry))
    .filter((path) => !generatedTypes.test(toPosix(relative(folder, path))))
    .map((path) => toPosix(relative(dir, path)));

  const tsconfig = {
    extends: toPosix(relative(dir, root)),
    include: [...own, `${slot}/types/**/*.ts`, `${slot}/dev/types/**/*.ts`],
  };

  mkdirSync(dir, { recursive: true });
  writeFileSync(file, `${JSON.stringify(tsconfig, null, 2)}\n`);

  return toPosix(relative(cwd, file));
}
