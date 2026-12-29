import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

import { describe, expect, it } from 'vitest';

interface CssRule {
  selectors: string[];
  declarations: Map<string, string>;
}

const root = resolve(import.meta.dirname, '../../..');
const uiSource = join(root, 'packages/ui/src');
const adminSource = join(uiSource, 'admin');

const anchorSelectorPattern = /(^|[\s>+~(,])a(?=$|[\s.:#[>+~),])|:any-link|:link|:visited/;

const stackingOnly = (rule: CssRule) =>
  [...rule.declarations.keys()].every((property) => ['position', 'z-index'].includes(property));

function listCssFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);

    if (entry.isDirectory()) return listCssFiles(path);

    return entry.name.endsWith('.css') ? [path] : [];
  });
}

function findClosingBrace(css: string, open: number): number {
  let depth = 0;

  for (let index = open; index < css.length; index++) {
    if (css[index] === '{') depth++;

    if (css[index] === '}') depth--;

    if (depth === 0) return index;
  }

  throw new Error(`Unclosed block at ${open}`);
}

function splitSelectors(prelude: string): string[] {
  const selectors: string[] = [];
  let depth = 0;
  let start = 0;

  for (let index = 0; index < prelude.length; index++) {
    if (prelude[index] === '(') depth++;

    if (prelude[index] === ')') depth--;

    if (prelude[index] === ',' && depth === 0) {
      selectors.push(prelude.slice(start, index));
      start = index + 1;
    }
  }

  return [...selectors, prelude.slice(start)].map((selector) =>
    selector.replace(/\s+/g, ' ').trim(),
  );
}

function parseDeclarations(body: string): Map<string, string> {
  const entries = body
    .split(';')
    .map((declaration) => declaration.trim())
    .filter(Boolean)
    .map((declaration) => {
      const colon = declaration.indexOf(':');

      return [declaration.slice(0, colon).trim(), declaration.slice(colon + 1).trim()] as const;
    });

  return new Map(entries);
}

function parseRules(css: string): CssRule[] {
  const rules: CssRule[] = [];
  let index = 0;

  while (css.indexOf('{', index) !== -1) {
    const open = css.indexOf('{', index);
    const close = findClosingBrace(css, open);
    const prelude = css.slice(index, open).split(';').at(-1)!.trim();
    const body = css.slice(open + 1, close);

    index = close + 1;

    if (['@layer', '@media', '@supports'].some((name) => prelude.startsWith(name))) {
      rules.push(...parseRules(body));
      continue;
    }

    if (prelude.startsWith('@')) continue;

    rules.push({
      selectors: splitSelectors(prelude),
      declarations: parseDeclarations(body),
    });
  }

  return rules;
}

function readRules(path: string): CssRule[] {
  return parseRules(readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''));
}

describe('asChild link styles', () => {
  it('admin stylesheets target anchors only under a class', () => {
    const files = listCssFiles(adminSource);

    const offenders = files.flatMap((file) =>
      readRules(file)
        .flatMap((rule) => rule.selectors)
        .filter((selector) => anchorSelectorPattern.test(selector) && !selector.includes('.'))
        .map((selector) => `${file}: ${selector}`),
    );

    expect(files.length).toBeGreaterThan(10);
    expect(offenders).toEqual([]);
  });

  it('no @frogbotai/ui stylesheet outside the admin and the reset targets bare anchors', () => {
    const files = listCssFiles(uiSource).filter(
      (file) => !file.startsWith(adminSource + sep) && file !== join(uiSource, 'reset.css'),
    );

    const offenders = files.flatMap((file) =>
      readRules(file)
        .filter((rule) => !stackingOnly(rule))
        .flatMap((rule) => rule.selectors)
        .filter((selector) => anchorSelectorPattern.test(selector))
        .map((selector) => `${file}: ${selector}`),
    );

    expect(files.length).toBeGreaterThan(20);
    expect(offenders).toEqual([]);
  });
});
