#!/usr/bin/env node

import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { docsFences } from './lib/markdown.mjs';
import { ROOT } from './lib/workspace.mjs';

export const DESIGN = 'skills/frogbot/reference/ADMIN-DESIGN.md';

/** Every skill reference whose component and token names are checked. */
export const DESIGNS = [DESIGN, 'skills/frogbot/reference/DESIGN-JUDGMENT.md'];

const UI_SRC = 'packages/ui/src';

const UI_INDEX = 'packages/ui/src/index.ts';

const CODE_SPAN = /`([^`\n]+)`/g;

const TOKEN = /--[a-z][\w-]*/g;

const COMPONENT = /^[A-Z][A-Za-z]+$/;

const JSX_TAG = /(?<![\w.])<([A-Z][A-Za-z]*)(?![\w.])/g;

const UI_IMPORT =
  /import\s*(?:type\s+)?(?:(\w+)\s*,?\s*)?(?:\{([^}]*)\})?\s*from\s*['"]@frogbotai\/ui['"]/g;

const EXPORT_LIST = /export\s*(?:type\s*)?\{([^}]*)\}/g;

const TOKEN_DEFINITION = /(--[a-z][\w-]*)\s*:/g;

function names(list) {
  return list
    .split(',')
    .map((name) =>
      name
        .trim()
        .replace(/^type\s+/, '')
        .split(/\s+as\s+/)
        .pop()
        .trim(),
    )
    .filter(Boolean);
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

export function namedInDesign(markdown) {
  const tokens = [];
  const components = [];
  const { fences, outside } = docsFences(markdown);

  for (const { line, content } of outside) {
    for (const [, span] of content.matchAll(CODE_SPAN)) {
      for (const [token] of span.matchAll(TOKEN)) tokens.push({ name: token, line });

      const parts = span.split(/,\s*/);

      if (parts.every((part) => COMPONENT.test(part))) {
        for (const name of parts) components.push({ name, line });
      }
    }
  }

  for (const { line, content } of fences) {
    for (const match of content.matchAll(UI_IMPORT)) {
      const at = line + lineOf(content, match.index) - 1;

      for (const name of [match[1], ...names(match[2] ?? '')].filter(Boolean)) {
        components.push({ name, line: at });
      }
    }

    for (const match of content.matchAll(JSX_TAG)) {
      components.push({ name: match[1], line: line + lineOf(content, match.index) - 1 });
    }

    for (const match of content.matchAll(TOKEN)) {
      tokens.push({ name: match[0], line: line + lineOf(content, match.index) - 1 });
    }
  }

  return { tokens, components };
}

export function uiExports(source) {
  return new Set([...source.matchAll(EXPORT_LIST)].flatMap((match) => names(match[1])));
}

export function uiTokens(stylesheets) {
  return new Set(
    stylesheets.flatMap((css) => [...css.matchAll(TOKEN_DEFINITION)].map((match) => match[1])),
  );
}

export function checkDesign({ markdown, exports, tokens, file = DESIGN }) {
  const named = namedInDesign(markdown);
  const problems = [];

  for (const { name, line } of named.tokens) {
    if (!tokens.has(name)) {
      problems.push(`${file}:${line} names token ${name}, which ${UI_SRC} doesn't define`);
    }
  }

  for (const { name, line } of named.components) {
    if (!exports.has(name)) {
      problems.push(`${file}:${line} names ${name}, which @frogbotai/ui doesn't export`);
    }
  }

  return problems;
}

export function readDesign({ root = ROOT, file = DESIGN } = {}) {
  return {
    file,
    markdown: readFileSync(path.join(root, file), 'utf8'),
    exports: uiExports(readFileSync(path.join(root, UI_INDEX), 'utf8')),
    tokens: uiTokens(
      globSync(`${UI_SRC}/**/*.css`, { cwd: root }).map((file) =>
        readFileSync(path.join(root, file), 'utf8'),
      ),
    ),
  };
}

function main() {
  const inputs = DESIGNS.map((file) => readDesign({ file }));
  const problems = inputs.flatMap((input) => checkDesign(input));

  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);

    console.error(`\n[check-skill-design] FAIL - ${problems.length} problem(s).`);
    process.exit(1);
  }

  const named = inputs.map((input) => namedInDesign(input.markdown));
  const tokens = named.reduce((total, { tokens }) => total + tokens.length, 0);
  const components = named.reduce((total, { components }) => total + components.length, 0);

  console.log(
    `[check-skill-design] OK - ${tokens} tokens and ${components} components found in ${inputs.length} files.`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
