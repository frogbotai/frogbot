import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const STATIC_IMPORT = /^import\s+(?!type\b)[^;]*?from\s+'([^']+)'/gm;

function sourceFile(from: string, specifier: string): string {
  const base = resolve(dirname(from), specifier.replace(/\.js$/, ''));

  return [`${base}.ts`, `${base}.tsx`].find((path) => existsSync(path)) ?? base;
}

function staticImports(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen;

  seen.add(file);

  for (const [, source] of readFileSync(file, 'utf8').matchAll(STATIC_IMPORT)) {
    if (source.startsWith('.')) {
      staticImports(sourceFile(file, source), seen);
    } else {
      seen.add(source);
    }
  }

  return seen;
}

describe('coreFileViewers', () => {
  it('imports no zip library, which only the lazy Office viewers need', () => {
    const file = resolve(__dirname, '../../../../packages/ui/src/chat/panel/core-viewers.ts');

    expect([...staticImports(file)].filter((name) => !name.startsWith('/'))).not.toContain(
      'fflate',
    );
  });
});
