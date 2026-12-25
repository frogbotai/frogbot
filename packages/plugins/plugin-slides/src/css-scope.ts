/// <reference path="./css-tree.d.ts" />

import type {
  Atrule,
  CssNode,
  Declaration,
  ListItem,
  ParseOptions,
  Raw,
  Rule,
  Selector,
} from 'css-tree';
import generate from 'css-tree/generator';
import parse from 'css-tree/parser';
import { tokenize, tokenTypes } from 'css-tree/tokenizer';
import walk from 'css-tree/walker';

import { SLIDE_LIMITS } from './limits.js';

const LOCAL_URL = /^(?:#|\/_blob\/|\/api\/|data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml))/i;

const URL_FUNCTIONS = new Set(['-webkit-image-set', 'image', 'image-set', 'src', 'url']);

const CLOSERS = new Map([
  [tokenTypes.Function, tokenTypes.RightParenthesis],
  [tokenTypes.LeftParenthesis, tokenTypes.RightParenthesis],
  [tokenTypes.LeftSquareBracket, tokenTypes.RightSquareBracket],
  [tokenTypes.LeftCurlyBracket, tokenTypes.RightCurlyBracket],
]);

class OverLimit extends Error {}

function isExternal(node: CssNode): boolean {
  if (node.type === 'Url') return !LOCAL_URL.test(node.value);

  return (
    node.type === 'Function' &&
    (node.name.includes('\\') || URL_FUNCTIONS.has(node.name.toLowerCase()))
  );
}

function isUnsafe(node: CssNode): boolean {
  return node.type === 'Raw' || isExternal(node);
}

function clearLastParse(length: number): void {
  parse(';'.repeat(length + 1), { context: 'declarationList' });
}

function parseCss(css: string, context: ParseOptions['context']): CssNode {
  let mistakes = 0;

  clearLastParse(css.length);

  return parse(css, {
    context,
    parseCustomProperty: true,
    positions: true,
    onParseError() {
      mistakes += 1;

      if (mistakes > SLIDE_LIMITS.maxCssMistakesPerRule) throw new OverLimit();
    },
  });
}

function isNestedRule(node: CssNode): node is Declaration {
  return (
    node.type === 'Declaration' && node.value.type === 'Raw' && !node.property.startsWith('--')
  );
}

function readNodes(css: string, context: ParseOptions['context']): CssNode[] {
  const tree = parseCss(css, context);

  walk(tree, (node, item: ListItem<CssNode> | null) => {
    if (!item) return;
    if (isExternal(node)) item.data = { type: 'Identifier', name: 'none' };

    if (isNestedRule(node)) {
      item.data = {
        type: 'Raw',
        value: css.slice(node.loc?.start.offset, node.loc?.end.offset),
      };
    }
  });

  return 'children' in tree && tree.children ? tree.children.toArray() : [];
}

function readDeclarations(css: string): CssNode[] {
  return readNodes(css, 'declarationList').filter(
    (node) => node.type === 'Declaration' && !walk.find(node, isUnsafe),
  );
}

function readNestedRules({ value }: Raw): CssNode[] {
  return readNodes(value, 'stylesheet').flatMap((node) =>
    node.type === 'Raw' ? readDeclarations(node.value) : [node],
  );
}

function scopeSelector(selector: Selector, scope: string): string {
  const text = generate(selector);

  if (/^[+~]/.test(text)) return '';
  if (/^(?::root|html|body)$/i.test(text)) return scope;

  return /^section\b/i.test(text) ? `${scope} > ${text}` : `${scope} ${text}`;
}

function scopeNestedSelector({ children }: Selector, scope: string): string {
  let subject = null as ListItem<CssNode> | null;

  children.forEach((node, item) => {
    if (node.type === 'Combinator') subject = item.next;
    else subject ??= item;
  });

  if (!subject) return '';

  const startsWithName = ['NestingSelector', 'TypeSelector'].includes(subject.data.type);
  const inScope: Raw = { type: 'Raw', value: `:where(${scope}, ${scope} *)` };

  const next = startsWithName ? subject.next : subject;

  if (next) children.insertData(inScope, next);
  else children.appendData(inScope);

  return generate({ type: 'Selector', children });
}

function writeRule({ prelude, block }: Rule, scope: string, nesting: number): string {
  if (prelude.type === 'Raw' || walk.find(prelude, isUnsafe)) return '';

  const scopeOne = nesting > 0 ? scopeNestedSelector : scopeSelector;
  const selectors = prelude.children
    .toArray()
    .map((node) => (node.type === 'Selector' ? scopeOne(node, scope) : ''))
    .filter(Boolean);

  return selectors.length > 0
    ? `${selectors.join(', ')} { ${writeNodes(block.children.toArray(), scope, nesting + 1)} }`
    : '';
}

function writeKeyframe(node: CssNode, scope: string): string {
  return node.type === 'Rule' && !walk.find(node.prelude, isUnsafe)
    ? `${generate(node.prelude)} { ${writeNodes(node.block.children.toArray(), scope, 1)} }`
    : '';
}

function writeAtRule({ name, prelude, block }: Atrule, scope: string, nesting: number): string {
  if (!block || (prelude && walk.find(prelude, isUnsafe))) return '';

  const condition = prelude ? generate(prelude) : '';
  const nodes = block.children.toArray();

  switch (name.toLowerCase()) {
    case 'keyframes':
    case '-webkit-keyframes':
      return `@${name} ${condition} { ${nodes.map((node) => writeKeyframe(node, scope)).join(' ')} }`;
    case 'container':
    case 'media':
    case 'starting-style':
    case 'supports':
      return /prefers-reduced-motion:\s*reduce/i.test(condition)
        ? ''
        : `@${name} ${condition} { ${writeNodes(nodes, scope, nesting)} }`;
    default:
      return '';
  }
}

function writeNode(node: CssNode, scope: string, nesting: number): string {
  switch (node.type) {
    case 'Atrule':
      return writeAtRule(node, scope, nesting);
    case 'Declaration':
      return walk.find(node, isUnsafe) ? '' : `${generate(node)};`;
    case 'Raw':
      return nesting > 0 && nesting <= SLIDE_LIMITS.maxCssNesting
        ? writeNodes(readNestedRules(node), scope, nesting)
        : '';
    case 'Rule':
      return writeRule(node, scope, nesting);
    default:
      return '';
  }
}

function writeNodes(nodes: CssNode[], scope: string, nesting: number): string {
  return nodes
    .map((node) => writeNode(node, scope, nesting))
    .filter(Boolean)
    .join(nesting > 0 ? ' ' : '\n');
}

function splitRules(css: string): string[] {
  const rules: string[] = [];
  const closers: number[] = [];
  let start = 0;

  tokenize(css, (type, _start, end) => {
    const closer = CLOSERS.get(type);

    if (closer) closers.push(closer);
    if (type !== closers.at(-1)) return;

    closers.pop();

    if (type === tokenTypes.RightCurlyBracket && closers.length === 0) {
      rules.push(css.slice(start, end));
      start = end;
    }
  });

  return [...rules, css.slice(start)];
}

function scopeRule(rule: string, scope: string): string {
  try {
    return writeNodes(readNodes(rule, 'stylesheet'), scope, 0);
  } catch (error) {
    if (error instanceof OverLimit || error instanceof RangeError) return '';

    throw error;
  }
}

/**
 * Cleans deck CSS and scopes it to a slide container, so its rules reach nothing around the slide.
 *
 * - The CSS is parsed and written again from the rules and declarations the parser understood. A rule
 *   that is nested or broken past a limit is left out.
 * - Rules are parsed one at a time, because the parser reads the whole text again for each mistake.
 * - A nested rule such as `a:hover { … }` starts like a declaration, so what can't be read as one is
 *   read again as rules.
 * - Nested selectors are limited to elements inside the scope. A prefix can't do that, because `&`
 *   may stand anywhere, as in `:is(&, body) .menu`.
 * - `</style` comes out as `<\/style`, which CSS reads the same way, so the result can't close its
 *   `<style>`.
 * - It starts with neutral typography and block containers, so app classes such as Payload's `.card`
 *   can't impose a layout on the deck.
 */
export function scopeDeckCss(rawCss: string | undefined, scope: string): string {
  const rules = splitRules((rawCss ?? '').slice(0, SLIDE_LIMITS.maxDeckCssLength))
    .map((rule) => scopeRule(rule, scope))
    .filter(Boolean)
    .join('\n');

  return `${scope} { font: 16px/normal system-ui, sans-serif; letter-spacing: normal; white-space: normal; text-align: left; }
${scope} :where(div[class], header[class], footer[class], section[class]) { all: revert; box-sizing: border-box; display: block; }
${rules}`.replace(/<\/(?=style)/gi, '<\\/');
}

/**
 * Removes whatever would load from outside the app from an inline `style` attribute value. A style
 * with nothing to remove stays as it was written.
 */
export function sanitizeInlineStyle(style: string): string {
  try {
    const tree = parseCss(style, 'declarationList');

    return walk.find(tree, isUnsafe)
      ? readDeclarations(style)
          .map((node) => generate(node))
          .join(';')
      : style.trim();
  } catch (error) {
    if (error instanceof OverLimit || error instanceof RangeError) return '';

    throw error;
  }
}

/** Whether an SVG attribute value could load a file. A reference such as `url(#shade)` can't. */
export function loadsFile(value: string): boolean {
  return /\\|(?:image|image-set|src|url)\s*\(/i.test(
    value.replace(/url\(\s*(["']?)#[\w-]+\1\s*\)/gi, ''),
  );
}
