import { describe, expect, it } from 'vitest';

import { wideHasRules } from '../../../scripts/lib/wideHasRules.mjs';

describe('wideHasRules', () => {
  it.each([
    'td:has(> .done) > :not(.done, .pencil) {}',
    '.row:has(.open) > * {}',
    '.row:has(.open) td {}',
    '.row:not(:has(.open)) .cell a::after {}',
    '.row:has(.open) > :is(.cell, a) {}',
    '.row:has(.open) ~ :nth-child(1 of .cell) {}',
    '.row:is(.a, :has(> .open)) + span:hover {}',
    ':where(.row:has(.open) td) {}',
    '.row:has(.open) .cell, .row:has(.open) td {}',
    '.row:has(.open) { &:hover { > td {} } }',
    '.row { &:has(.open) td {} }',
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
    '.row:has(.open) > td[data-title]::before {}',
    '.row:has(.open) > :is(.cell, [data-title]):not(.x) {}',
    '.row:has(.open) { .cell { color: red; } }',
    '.row:has(.open) { &:hover { color: red; } }',
    '.row td { .open:has(.x) {} }',
    '/* .row:has(.open) td {} */ .a::after { content: "}.row:has(.b) td {"; }',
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
      '      > td {',
      '      color: red;',
      '    }',
      '  }',
      '',
      '  .row:has(.open) > span {}',
      '}',
    ];

    expect(wideHasRules(css.join('\n'))).toEqual([6, 12]);
  });
});
