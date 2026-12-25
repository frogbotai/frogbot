import { describe, expect, it } from 'vitest';

import {
  sanitizeInlineStyle,
  scopeDeckCss,
} from '../../../packages/plugins/plugin-slides/src/css-scope.js';

const BASE_RULES = scopeDeckCss('', '.s').trimEnd();

function scope(css: string): string {
  return scopeDeckCss(css, '.s').slice(BASE_RULES.length).replace(/\s+/g, ' ').trim();
}

describe('scopeDeckCss', () => {
  it.each([
    ['h1, .a > b { color: red }', '.s h1, .s .a>b { color:red; }'],
    [':root { --a: 1; --b: 0 1px }', '.s { --a:1; --b:0 1px; }'],
    ['section.dark { color: red', '.s > section.dark { color:red; }'],
    [':is(.a, .b) [title="a,b"] { top: 0 }', '.s :is(.a,.b) [title="a,b"] { top:0; }'],
    ['@media (width > 9px) { p { top: 0 } }', '@media (width>9px) { .s p { top:0; } }'],
    ['@keyframes a { 50% { top: 0;; left: 0 } }', '@keyframes a { 50% { top:0; left:0; } }'],
    ['.a { width: if(style(--a): 1px; else: 2px); top: 0 }', '.s .a { top:0; }'],
    [
      '@import "a"; @property --a { inherits: false } @supports (top: 0) { p { top: 0 } } p { top: 1px }',
      '.s p { top:1px; }',
    ],
  ])('scopes %s', (css, scoped) => {
    expect(scope(css)).toBe(scoped);
  });

  it.each([
    ['.a { &:hover { top: 0 } top: 1px }', '&:where(.s, .s *):hover { top:0; } top:1px;'],
    ['.a { > p, &::after { top: 0 } }', '>p:where(.s, .s *), &:where(.s, .s *)::after { top:0; }'],
    ['.a { > /* b */ *|p { top: 0 } }', '>*|p:where(.s, .s *) { top:0; }'],
    [
      '.a { b { i { top: 0 } } top: 0 }',
      'b:where(.s, .s *) { i:where(.s, .s *) { top:0; } } top:0;',
    ],
    ['.a { :is(&, body) .menu { top: 0 } }', ':is(&,body) :where(.s, .s *).menu { top:0; }'],
    [
      '.a { @media print { ~ .menu { top: 0 } } }',
      '@media print { ~:where(.s, .s *).menu { top:0; } }',
    ],
  ])('keeps the nested rule in %s inside the scope', (css, body) => {
    expect(scope(css)).toBe(`.s .a { ${body} }`);
  });

  it.each([
    ['a bracket in a string', '.a { content: "{" } .menu { top: 0 } .b { left: 0 }'],
    ['a string left open', '.a { content: "\n} .menu { top: 0 } .b { content: "}'],
    ['a parenthesis left open', '.a { color: ( } .menu { top: 0 } ) } .menu { top: 0 }'],
    ['a sibling of the slide', '~ .menu, .menu { top: 0 }'],
    [
      'a property without a name',
      '.a { --:hover, :is(&, body) .menu { top: 0 } } .menu { top: 0 }',
    ],
    ['a tag in a value', '.a{--x:</**/*{*/} .menu { top: 0 }} .menu { top: 0 }'],
    ['two files in a value', '.a{--x:url(//a)url(/api/*){(*/)} .menu { top: 0 }} .menu { top: 0 }'],
    ['a sign in a value', '.a{--x:×url(/api/*){(*/)} .menu { top: 0 }'],
  ])('scopes a rule that follows %s', (_name, css) => {
    expect(
      scope(css)
        .match(/[^{}]*\.menu[^}]*\}/g)
        ?.map((rule) => rule.trim()),
    ).toEqual(['.s .menu { top:0; }']);
  });

  it('cannot close the style tag it is written into', () => {
    expect(scope('a::after { content: "</style>" }')).toBe('.s a::after { content:"<\\/style>"; }');
  });

  it.each([
    '&{'.repeat(50_000),
    '@media{'.repeat(14_000),
    '('.repeat(100_000),
    `a{${'b;'.repeat(49_000)}`,
    `a{b:${'"\n'.repeat(49_000)}`,
    `a{--x:${'{}'.repeat(49_000)}`,
    `a{${'b{'.repeat(49_000)}`,
  ])('answers quickly for %.12s', (css) => {
    const started = performance.now();

    scope(css);

    expect(performance.now() - started).toBeLessThan(2_000);
  });
});

describe('sanitizeInlineStyle', () => {
  it.each([
    'color: red; overscroll-behavior: contain',
    'background: url(/api/media/1) no-repeat, url("/_blob/1")',
    `mask: url('data:image/png;base64,AA'); filter: url(#blur)`,
  ])('keeps %s', (style) => {
    expect(sanitizeInlineStyle(style)).toBe(style);
  });

  it.each([
    'url(https://example.com/a)',
    'url( "https://example.com/a)b" )',
    'url(https://example.com/a',
    'image-set("https://example.com/a" 1x)',
    'src("https://example.com/a")',
    'u\\72l("https://example.com/a")',
  ])('replaces %s', (value) => {
    expect(sanitizeInlineStyle(`color: red; background: ${value}`)).toBe(
      'color:red;background:none',
    );
  });

  it.each([
    'u\\72l(https://example.com/a)',
    'url/* */(https://example.com/a)',
    'url)(https://example.com/a)',
  ])('leaves out %s', (value) => {
    expect(sanitizeInlineStyle(`color: red; background: ${value}`)).toBe('color:red');
  });

  it('keeps the value around a replaced URL apart', () => {
    const text = '"*/);background:url(https://example.com/a);"';

    expect(sanitizeInlineStyle(`background:url(//a)url(/api/*)${text}`)).toBe(
      `background:none url(/api/*)${text}`,
    );
  });

  it('answers quickly for a long run of spaces', () => {
    const started = performance.now();

    sanitizeInlineStyle(`background: url(${' '.repeat(50_000)}x"`);

    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
