import {
  type CSSToken,
  isTokenFunction,
  isTokenString,
  isTokenURL,
  isTokenWhitespace,
  tokenize,
  TokenType,
} from '@csstools/css-tokenizer';

import { SLIDE_LIMITS } from './schema.js';

type Part = { type: TokenType; text: string; depth: number };

type Statement = { prelude: Part[]; block?: Part[] };

const LOCAL_URL = /^(?:#|\/_blob\/|\/api\/|data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml))/i;

const OTHER_URL_FUNCTIONS = new Set(['image', 'image-set', '-webkit-image-set', 'src']);

const CLOSERS = new Map<TokenType, { type: TokenType; text: string }>([
  [TokenType.Function, { type: TokenType.CloseParen, text: ')' }],
  [TokenType.OpenParen, { type: TokenType.CloseParen, text: ')' }],
  [TokenType.OpenSquare, { type: TokenType.CloseSquare, text: ']' }],
  [TokenType.OpenCurly, { type: TokenType.CloseCurly, text: '}' }],
]);

const DROPPED_TOKENS = new Set<TokenType>([
  TokenType.BadString,
  TokenType.BadURL,
  TokenType.CloseCurly,
  TokenType.CloseParen,
  TokenType.CloseSquare,
  TokenType.Comment,
]);

const KEPT_AT_RULES = new Set(['@keyframes', '@-webkit-keyframes', '@property']);

const NESTING_AT_RULES = new Set(['@media', '@starting-style']);

const SEPARATOR = { type: TokenType.Comment, text: '/**/' };

const MAX_RULE_NESTING = 10;

function isExternal(tokens: CSSToken[], at: number): boolean {
  const token = tokens[at];

  if (isTokenURL(token)) return !LOCAL_URL.test(token[4].value);
  if (!isTokenFunction(token)) return false;

  const name = token[4].value.toLowerCase();

  if (name !== 'url') return OTHER_URL_FUNCTIONS.has(name);

  const url = tokens.slice(at + 1, at + 3).find((next) => !isTokenWhitespace(next));

  return !isTokenString(url) || !LOCAL_URL.test(url[4].value);
}

function readCss(css: string): Part[] {
  const tokens = tokenize({ css: `${css}\n\n` });
  const open: { type: TokenType; text: string }[] = [];
  const parts: Part[] = [];
  let externalDepth = Infinity;

  tokens.forEach((token, at) => {
    const [type, text] = token;
    const closes = open.at(-1)?.type === type;

    if (closes) open.pop();

    const depth = open.length;
    const closer = CLOSERS.get(type);

    if (closer) open.push(closer);

    if (depth > externalDepth || type === TokenType.EOF) return;

    if (depth === externalDepth && closes) {
      externalDepth = Infinity;
    } else if (isExternal(tokens, at)) {
      parts.push({ type: TokenType.Ident, text: 'none', depth });

      if (closer) externalDepth = depth;
    } else if (closes || !(DROPPED_TOKENS.has(type) || text === '\\')) {
      parts.push({ type, text, depth });
    } else {
      parts.push({ ...SEPARATOR, depth });
    }
  });

  open.splice(externalDepth);

  while (open.length > 0) {
    const closer = open.pop()!;

    parts.push({ ...closer, depth: open.length });
  }

  return trim(parts);
}

function isBlank({ type }: Part): boolean {
  return type === TokenType.Whitespace || type === TokenType.Comment;
}

function trim(parts: Part[]): Part[] {
  const kept = parts.map((part) => !isBlank(part));

  return parts.slice(kept.indexOf(true), kept.lastIndexOf(true) + 1);
}

function write(parts: Part[]): string {
  return parts.map(({ text }) => text).join('');
}

function isCustomProperty(prelude: Part[]): boolean {
  const [name, colon] = prelude.filter((part) => !isBlank(part));

  return Boolean(name?.text.startsWith('--')) && colon?.type === TokenType.Colon;
}

function splitStatements(parts: Part[]): Statement[] {
  const statements: Statement[] = [];
  const depth = parts[0]?.depth;
  let prelude: Part[] = [];
  let blockStart = -1;

  parts.forEach((part, at) => {
    const here = part.depth === depth;

    if (here && part.type === TokenType.OpenCurly && !isCustomProperty(prelude)) {
      blockStart = at + 1;
    } else if (here && part.type === TokenType.CloseCurly && blockStart !== -1) {
      statements.push({ prelude: trim(prelude), block: parts.slice(blockStart, at) });
      prelude = [];
      blockStart = -1;
    } else if (here && part.type === TokenType.Semicolon) {
      statements.push({ prelude: trim(prelude) });
      prelude = [];
    } else if (blockStart === -1) {
      prelude.push(part);
    }
  });

  return [...statements, { prelude: trim(prelude) }].filter(({ prelude }) => prelude.length > 0);
}

function splitSelectors(prelude: Part[]): Part[][] {
  const selectors: Part[][] = [[]];

  for (const part of prelude) {
    if (part.type === TokenType.Comma && part.depth === prelude[0].depth) selectors.push([]);
    else selectors.at(-1)!.push(part);
  }

  return selectors.map(trim).filter((selector) => selector.length > 0);
}

function isCombinator({ type, text }: Part): boolean {
  return type === TokenType.Whitespace || (type === TokenType.Delim && '>+~'.includes(text));
}

function scopeSelector(selector: Part[], scope: string): string {
  const text = write(selector);

  if (/^[+~]/.test(text)) return '';
  if (/^(?::root|html|body)$/i.test(text)) return scope;

  return /^section\b/i.test(text) ? `${scope} > ${text}` : `${scope} ${text}`;
}

function scopeNestedSelector(selector: Part[], scope: string): string {
  const { depth } = selector[0];
  const start =
    selector.map((part) => part.depth === depth && isCombinator(part)).lastIndexOf(true) + 1;

  if (start === selector.length) return '';

  const first = selector[start];
  const at = first.type === TokenType.Ident || '&*'.includes(first.text) ? start + 1 : start;

  return `${write(selector.slice(0, at))}:where(${scope}, ${scope} *)${write(selector.slice(at))}`;
}

function scopeStatement({ prelude, block }: Statement, scope: string, nested: boolean): string {
  const text = write(prelude);

  if (prelude[0].type === TokenType.AtKeyword) {
    const name = prelude[0].text.toLowerCase();

    if (!block || /prefers-reduced-motion\s*:\s*reduce/i.test(text)) return '';
    if (KEPT_AT_RULES.has(name)) return `${text} { ${write(block)} }`;

    return NESTING_AT_RULES.has(name) ? `${text} { ${scopeRules(block, scope, nested)} }` : '';
  }

  if (!block) return nested ? `${text};` : '';

  const selectors = splitSelectors(prelude)
    .map((selector) => (nested ? scopeNestedSelector : scopeSelector)(selector, scope))
    .filter(Boolean);

  return selectors.length > 0
    ? `${selectors.join(', ')} { ${scopeRules(block, scope, true)} }`
    : '';
}

function scopeRules(parts: Part[], scope: string, nested = false): string {
  if (parts[0]?.depth > MAX_RULE_NESTING) return '';

  return splitStatements(parts)
    .map((statement) => scopeStatement(statement, scope, nested))
    .filter(Boolean)
    .join('\n');
}

/**
 * Cleans deck CSS and scopes it to a slide container, so its rules reach nothing around the slide.
 *
 * - The CSS is read token by token and written again with matching brackets, so a rule can't close
 *   its block early. Dropped tokens leave an empty comment, which keeps their neighbors apart.
 * - Nested selectors are limited to elements inside the scope. A prefix can't do that, because `&`
 *   may stand anywhere, as in `:is(&, body) .menu`.
 * - `</` comes out as `<\/`, which CSS reads the same way, so the result can't close its `<style>`.
 * - It starts with neutral typography and block containers, so app classes such as Payload's `.card`
 *   can't impose a layout on the deck.
 */
export function scopeDeckCss(rawCss: string | undefined, scope: string): string {
  const css = (rawCss ?? '').slice(0, SLIDE_LIMITS.maxDeckCssLength);

  return `${scope} { font: 16px/normal system-ui, sans-serif; letter-spacing: normal; white-space: normal; text-align: left; }
${scope} :where(div[class], header[class], footer[class], section[class]) { all: revert; box-sizing: border-box; display: block; }
${scopeRules(readCss(css), scope)}`.replace(/<\//g, '<\\/');
}

/** Removes whatever would load from outside the app from an inline `style` attribute value. */
export function sanitizeInlineStyle(style: string): string {
  return write(readCss(style));
}
