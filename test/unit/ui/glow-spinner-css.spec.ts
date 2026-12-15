import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const css = readFileSync(join(root, 'packages/ui/src/components/glow-spinner.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

const ruleFor = (selector: string) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selectors]) => selectors.split(',').some((part) => part.trim() === selector))
    .map(([, , body]) => body)
    .join(';');

describe('glow-spinner.css', () => {
  it("draws Payload's own spinner as the rainbow ring", () => {
    const ring = ruleFor('.icon--spinner');

    expect(ring).toContain('border-radius: 50%');
    expect(ring).toContain('var(--fb-glow-spinner-pink)');
    expect(ring).toContain('mask:');
    expect(ruleFor('.icon--spinner path')).toContain('display: none');
  });

  it("holds Payload's spinner still under reduced motion", () => {
    const reduced = css.slice(css.indexOf('prefers-reduced-motion: reduce'));

    expect(reduced).toMatch(/\.icon--spinner[^{]*\{[^}]*animation: none/);
  });
});

describe('mic-control.css', () => {
  it('leaves the dictation spinner to GlowSpinner, with no ring override of its own', () => {
    const mic = readFileSync(join(root, 'packages/ui/src/chat/mic-control.css'), 'utf8');

    expect(mic).not.toContain('fb-glow-spinner__ring');
  });
});
