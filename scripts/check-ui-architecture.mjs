import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { unslidButtons } from './lib/unslidButtons.mjs';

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

  if (file.endsWith('.tsx')) {
    unslid.push(...unslidButtons(file, source).map((line) => `${file}:${line}`));
  }
}

const plugins = path.resolve('packages/plugins');

for (const plugin of fs.readdirSync(plugins)) {
  const src = path.join(plugins, plugin, 'src');

  if (!fs.existsSync(src)) continue;

  for (const file of fs
    .readdirSync(src, { recursive: true })
    .filter((name) => name.endsWith('.tsx'))) {
    const at = path.join('packages/plugins', plugin, 'src', file);

    unslid.push(
      ...unslidButtons(at, fs.readFileSync(path.join(src, file), 'utf8')).map(
        (line) => `${at}:${line}`,
      ),
    );
  }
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
