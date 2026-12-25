import { statSync } from 'node:fs';
import { resolve } from 'node:path';

export function resolveSourceDir(cwd: string): string {
  const srcDir = resolve(cwd, 'src');

  return statSync(srcDir, { throwIfNoEntry: false })?.isDirectory() ? srcDir : resolve(cwd);
}
