import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../../..');
const css = readFileSync(join(root, 'packages/ui/src/chat/tool-card.css'), 'utf8');

const spinnerRules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map(([, selectors, body]) => ({
    selector: selectors.trim().replace(/\s+/g, ' '),
    properties: body
      .split(';')
      .map((declaration) => declaration.split(':')[0]?.trim())
      .filter(Boolean),
  }))
  .filter(({ selector }) => selector.includes('fb-tool-card__spinner'));

describe('tool-card.css', () => {
  it("only sizes and places the to-do list's spinner, so a running tool looks the same", () => {
    const properties = new Set(spinnerRules.flatMap((rule) => rule.properties));

    expect(spinnerRules.length).toBeGreaterThan(0);
    expect([...properties].sort()).toEqual(['--fb-glow-spinner-size', 'margin']);
  });

  it("shrinks the one-line step's spinner through its size, so the ring and halo scale with it", () => {
    expect(spinnerRules.map((rule) => rule.selector)).toEqual([
      '.fb-tool-card__spinner',
      '.fb-tool-card--line .fb-tool-card__spinner',
    ]);
  });
});
