import assert from 'node:assert/strict';
import fs from 'node:fs';

import { unslidButtons } from './lib/unslidButtons.mjs';
import { wideHasRules } from './lib/wideHasRules.mjs';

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

const files = fs.globSync('packages/ui/src/**/*.{ts,tsx,css}');

assert.ok(files.length > 0, 'packages/ui/src has no source files');

for (const file of files) {
  const source = fs.readFileSync(file, 'utf8');

  for (const value of forbidden) assert.ok(!source.includes(value), `${file} contains ${value}`);

  if (file.endsWith('.css')) {
    assert.ok(!source.includes('@payloadcms/'), `${file} contains @payloadcms/`);
  }
}

const unslid = fs
  .globSync(['packages/ui/src/**/*.tsx', 'packages/plugins/*/src/**/*.tsx'])
  .sort()
  .flatMap((file) =>
    unslidButtons(file, fs.readFileSync(file, 'utf8')).map((line) => `${file}:${line}`),
  );

const wide = fs
  .globSync(['packages/ui/src/**/*.css', 'packages/plugins/*/src/**/*.css'])
  .sort()
  .flatMap((file) => wideHasRules(fs.readFileSync(file, 'utf8')).map((line) => `${file}:${line}`));

for (const at of unslid) {
  console.error(`[check-ui-architecture] ${at} <button> has no slide.
  Add fb-slide-up-1 (action), fb-slide-right-1 (row), fb-slide-left-1 (back or collapse),
  or fb-slide-none (stays still). Or use <Button>, which slides up.`);
}

for (const at of wide) {
  console.error(`[check-ui-architecture] ${at} :has() styles an element named only by *, :not() or a pseudo-class.
  Every element added to the page would then restyle the page. Name the element by a class or tag, select
  it as a sibling (~), or set a custom property on the :has() element and read it with var().`);
}

if (unslid.length > 0 || wide.length > 0) process.exit(1);

console.log(`[check-ui-architecture] ${files.length} source files passed.`);
