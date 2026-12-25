import { describe, expect, it } from 'vitest';

import {
  loadsFile,
  sanitizeInlineStyle,
  scopeDeckCss,
} from '../../../packages/plugins/plugin-slides/src/css-scope.js';
import { runInTime } from './runInTime.js';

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
    ['@-webkit-keyframes a { to { top: 0 } }', '@-webkit-keyframes a { to { top:0; } }'],
    ['@starting-style { p { top: 0 } }', '@starting-style { .s p { top:0; } }'],
    ['@media (prefers-reduced-motion: reduce) { p { top: 0 } }', ''],
    ['.a { width: if(style(--a): 1px; else: 2px); top: 0 }', '.s .a { top:0; }'],
    [
      '@import "a"; @property --a { inherits: false } @layer a { p { top: 0 } } p { top: 1px }',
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
    ['.a { li :hover { top: 0 } }', 'li :where(.s, .s *):hover { top:0; }'],
    [
      '.a { a:hover { top: 0 } left: 0; p::before { b:not(.c) { top: 0 } } }',
      'a:where(.s, .s *):hover { top:0; } left:0; p:where(.s, .s *)::before { b:where(.s, .s *):not(.c) { top:0; } }',
    ],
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
    `a{${'b:hover{'.repeat(12_000)}`,
  ])('answers quickly for %.12s', (css) => {
    expect(() => runInTime(() => scope(css))).not.toThrow();
  });

  it('keeps every nested rule of a large deck', () => {
    const css = '.a{ h2{color:red} }'.repeat(1_200);

    expect(scope(css).match(/h2:where\(\.s, \.s \*\) \{ color:red; \}/g)).toHaveLength(1_200);
  });

  it('drops only the rule with too many mistakes', () => {
    const typos = '.v { colr red }'.repeat(1_100);
    const broken = `.v { ${'colr; '.repeat(1_100)} color: red }`;

    expect(scope(`${typos} ${broken} .card { top: 0 }`)).toMatch(/\.s \.card \{ top:0; \}$/);
    expect(scope(broken)).toBe('');
  });

  it.each([
    '@supports (display:grid { .a { top: 0 } }',
    '@supports (width: if(else: 1px)) { .a { top: 0 } }',
    '@supports (width: attr(data-w type(<length>))) { .a { top: 0 } }',
    '@media (min-width: src(x)) { .a { top: 0 } }',
    '@container (width > image(1px)) { .a { top: 0 } }',
  ])('drops only the rule with a condition it cannot read: %s', (css) => {
    expect(scope(`.card { top: 0 } ${css}`)).toBe('.s .card { top:0; }');
  });

  it.each(['@container (width > 100px)', '@media print', '@supports (display:grid)'])(
    'scopes the rules in %s, nested or not',
    (condition) => {
      expect(scope(`${condition} { .a { top: 0 } }`)).toMatch(
        /^@\w+ [^{]+\{ \.s \.a \{ top:0; \} \}$/,
      );
      expect(scope(`.a { ${condition} { top: 0 } }`)).toMatch(
        /^\.s \.a \{ @\w+ [^{]+\{ top:0; \} \}$/,
      );
    },
  );

  it('reads a stray bracket the same after CSS with many open brackets', () => {
    const css = '.b { width: calc(1px)) } .c { top: 0 }';
    const scoped = scope(css);

    scope(`a{b:${'('.repeat(100)}`);

    expect(() => runInTime(() => expect(scope(css)).toBe(scoped))).not.toThrow();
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
    const style = `background: url(${' '.repeat(50_000)}x"`;

    expect(() => runInTime(() => sanitizeInlineStyle(style))).not.toThrow();
  });
});

describe('loadsFile', () => {
  it.each([
    ['url(#shade)', false],
    ['url( "#shade" ) none', false],
    ['url(/api/media/1)', true],
    ['image-set("/a" 1x)', true],
    ['u\\72l(/a)', true],
  ])('answers %s with %s', (value, loads) => {
    expect(loadsFile(value)).toBe(loads);
  });
});
