import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { expect, it } from 'vitest';

const cwd = resolve(import.meta.dirname, '../../..');

it('keeps shadow and blur filters out of stylesheets with an endless animation, which would redraw them every frame', () => {
  const endless = globSync(['packages/ui/src/**/*.css', 'packages/plugins/*/src/**/*.css'], { cwd })
    .map((file) => ({ file, css: readFileSync(resolve(cwd, file), 'utf8') }))
    .filter(({ css }) => /animation[^;]*\binfinite\b/.test(css));

  const filtered = endless.filter(({ css }) => /[^-]filter:[^;]*(?:drop-shadow|blur)\(/.test(css));

  expect(endless.map(({ file }) => file)).toContain('packages/ui/src/glow.css');
  expect(filtered.map(({ file }) => file)).toEqual([]);
});
