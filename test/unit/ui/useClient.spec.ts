import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const src = join(root, 'packages/ui/src');

const files = (readdirSync(src, { recursive: true }) as string[])
  .filter((file) => file.endsWith('.tsx'))
  .map((file) => join(src, file));

const hooks = /\b(useState|useEffect|useLayoutEffect|useReducer|useRef)\b/;

describe('@frogbotai/ui client components', () => {
  it("marks every component that uses state or effects with 'use client', so a server component can render it", () => {
    const missing = files
      .filter((file) => {
        const code = readFileSync(file, 'utf8');

        return hooks.test(code) && !code.startsWith("'use client';");
      })
      .map((file) => relative(root, file));

    expect(missing).toEqual([]);
  });
});
