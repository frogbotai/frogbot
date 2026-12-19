import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../../../..');
const read = (path: string) => readFileSync(join(root, 'packages/ui/src', path), 'utf8');

const css = read('admin/elements/ProgressBar/index.css');
const glow = read('glow.css');
const theme = read('theme.css');

it('loads with the admin styles, inside the frogbot layer', () => {
  expect(read('admin/styles.css')).toContain('@import "./elements/ProgressBar/index.css";');
  expect(css.trimStart().startsWith('@layer frogbot {')).toBe(true);
});

it("paints Payload's route progress bar 2px tall in the composer's glow colors", () => {
  for (const color of ['green', 'blue', 'purple', 'pink']) {
    const token = `--fb-glow-${color}`;

    expect(theme).toContain(`${token}:`);
    expect(glow).toContain(`var(${token}, #`);
    expect(css).toContain(`var(${token})`);
  }

  expect(css).toMatch(/\.progress-bar \{[^}]*height: 2px;/);
  expect(css).toMatch(/\.progress-bar__progress \{[^}]*background: linear-gradient\(\s*90deg/);
});

it('styles only the progress bar and keeps Payload timing outside reduced motion', () => {
  const selectors = [...css.matchAll(/^\s*([^\s@/*}][^{};]*)\{/gm)].map(([, selector]) =>
    selector.trim(),
  );

  expect(new Set(selectors)).toEqual(new Set(['.progress-bar', '.progress-bar__progress']));
  expect(css).not.toContain('--transition-duration');
  expect(css).not.toMatch(/@keyframes|animation/);

  const [motion, reduced] = css.split('@media (prefers-reduced-motion: reduce)');

  expect(motion).not.toMatch(/transition/);
  expect(reduced).toMatch(/\.progress-bar__progress \{\s*transition: none;\s*\}/);
});
