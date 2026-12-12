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
    expect([...properties].sort()).toEqual(['height', 'inset', 'margin', 'width']);
  });

  it('keeps the ring, its centre and its halo on the one-line step, at the smaller size', () => {
    const selectors = spinnerRules.map((rule) => rule.selector);

    expect(selectors).toContain('.fb-tool-card--line .fb-tool-card__spinner');
    expect(selectors).toContain('.fb-tool-card--line .fb-tool-card__spinner::before');
    expect(selectors).toContain(
      '.fb-tool-card--line .fb-tool-card__spinner .fb-glow-spinner__ring::after',
    );
  });
});
