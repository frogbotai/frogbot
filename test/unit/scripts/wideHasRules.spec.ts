import { describe, expect, it } from 'vitest';

import { wideHasRules } from '../../../scripts/lib/wideHasRules.mjs';

describe('wideHasRules', () => {
  it.each([
    'td:has(> .done) > :not(.done, .pencil) {}',
    '.row:has(.open) > * {}',
    '.row:HAS(.open) > * {}',
    '.row:has(.open) :not(.cell) {}',
    '.row:has(.open) :nth-child(2) {}',
    '.row:has(.open) :is(td, *) {}',
    '.row:has(.open) :is(*) {}',
    '.row:not(:has(.open)) .cell *::after {}',
    '.row:has(.open) > :is(.cell, :not(a)) {}',
    '.row:has(.open) ~ :nth-child(1 of .cell) {}',
    '.row:is(.a, :has(> .open)) + :not(span) {}',
    ':where(.row:has(.open) *) {}',
    '.row:has(.open) .cell, .row:has(.open) * {}',
    '.row:has(.open) { &:hover { > * {} } }',
    '.row:has(.open) { :not(.cell) {} }',
    '.row:has(.open) { & :is(*) {} }',
    '.row { &:has(.open) * {} }',
  ])('reports %s', (css) => {
    expect(wideHasRules(css)).toEqual([1]);
  });

  it.each([
    'td:has(> .done) {}',
    '.row > :not(div:has(> .open)) {}',
    ':where(.row td:has(> .open)) {}',
    'td > .done ~ :not(.done) {}',
    '.row:has(.open) > .cell {}',
    '.row:has(.open) #name {}',
    '.row:has(.open) td {}',
    '.row:has(.open) > td:not(.cell)::after {}',
    '.row:has(.open) :is(td, .cell) {}',
    '.row:has(.open) :where(td) {}',
    '.row:has(.open) { & :is(td) {} }',
    '.row:has(.open) > td[data-title]::before {}',
    '.row:has(.open) > :is(.cell, [data-title]):not(.x) {}',
    '.row:has(.open) { .cell { color: red; } }',
    '.row:has(.open) { &:hover { color: red; } }',
    '.row td { .open:has(.x) {} }',
    '/* .row:has(.open) * {} */ .a::after { content: "}.row:has(.b) * {"; }',
  ])('accepts %s', (css) => {
    expect(wideHasRules(css)).toEqual([]);
  });

  it('names the line of a rule inside layers and media queries', () => {
    const css = [
      '@layer frogbot {',
      '  @media (max-width: 767px) {',
      '    .a { color: red; }',
      '',
      '    /* The open row. */',
      '    .row:has(.open)',
      '      > * {',
      '      color: red;',
      '    }',
      '  }',
      '',
      '  .row:has(.open) > :not(span) {}',
      '}',
    ];

    expect(wideHasRules(css.join('\n'))).toEqual([6, 12]);
  });
});
