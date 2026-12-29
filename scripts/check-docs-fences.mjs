#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';

import { docsFences } from './lib/markdown.mjs';

const root = path.resolve(process.argv[2] ?? 'docs');

const failures = [];
const plainTextLanguages = new Set(['text', 'txt', 'plaintext']);
const commandPrefixes = [
  'npm ',
  'npx ',
  'pnpm ',
  'yarn ',
  'bun ',
  'node ',
  'tsx ',
  'git ',
  'cd ',
  'curl ',
  'wget ',
  'docker ',
  'kubectl ',
  'make ',
  'just ',
  'sh ',
  'bash ',
  'zsh ',
  'fish ',
];

const files = fs
  .readdirSync(root, { recursive: true })
  .filter((file) => file.endsWith('.mdx'))
  .sort();

let count = 0;

for (const file of files) {
  const source = path.join(root, file);
  const { fences } = docsFences(fs.readFileSync(source, 'utf8'));
  const fail = (line) => failures.push(`${path.relative(process.cwd(), source)}:${line}`);

  count += fences.length;

  for (const { language, line, content } of fences) {
    if (language === '') fail(line - 1);

    if (!plainTextLanguages.has(language)) continue;

    const lines = content.split('\n');
    const first = lines.findIndex((text) => text.trim() !== '');

    if (commandPrefixes.some((prefix) => lines[first]?.trimStart().startsWith(prefix))) {
      fail(line + first);
    }
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(failure);

  console.error(`\n[check-docs-fences] FAIL - ${failures.length} fence issue(s) found.`);
  process.exit(1);
}

console.log(`[check-docs-fences] OK - ${files.length} files and ${count} fences scanned.`);
