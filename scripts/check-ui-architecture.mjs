import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('packages/ui/src');
const forbidden = [
  'process.env',
  '@tauri-apps/',
  '@capacitor/',
  'electron',
  'expo-',
  'next/',
  'FrogBot Pro',
  'firmware.ai',
  'frogbot.ai/assets',
];

const stateAttribute =
  /\brole=\{?["'`]?(?:tab|switch|checkbox|radio)\b|\baria-(?:pressed|checked|selected)=/;

const slideClass = /\bfb-slide-(?:(?:up|right|left|down)-[123]|none)(?![\w-])/;

const files = fs
  .readdirSync(root, { recursive: true })
  .filter((file) => /\.(?:ts|tsx|css)$/.test(file));

const unslid = [];

for (const file of files) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');

  for (const value of forbidden) assert.ok(!source.includes(value), `${file} contains ${value}`);

  if (file.endsWith('.css')) {
    assert.ok(!source.includes('@payloadcms/'), `${file} contains @payloadcms/`);
  }

  if (file.endsWith('.tsx')) unslid.push(...findUnslidButtons(file, source));
}

if (unslid.length > 0) {
  for (const at of unslid) {
    console.error(`[check-ui-architecture] ${at} <button> has no slide.
  Add fb-slide-up-1 (action), fb-slide-right-1 (row), fb-slide-left-1 (back or collapse),
  or fb-slide-none (stays still). Or use <Button>, which slides up.`);
  }

  process.exit(1);
}

console.log(`[check-ui-architecture] ${files.length} source files passed.`);

function findUnslidButtons(file, source) {
  const found = [];

  for (const match of source.matchAll(/<button\b/g)) {
    const tag = openingTag(source, match.index);

    if (slideClass.test(tag) || stateAttribute.test(tag)) continue;
    found.push(`${file}:${source.slice(0, match.index).split('\n').length}`);
  }

  return found;
}

function openingTag(source, start) {
  let depth = 0;
  let quote = '';

  for (let index = start; index < source.length; index++) {
    const char = source[index];

    if (quote) {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'" || char === '`') {
      quote = char;
    } else if (char === '{') {
      depth++;
    } else if (char === '}') {
      depth--;
    } else if (char === '>' && depth === 0) {
      return source.slice(start, index + 1);
    }
  }

  return source.slice(start);
}
