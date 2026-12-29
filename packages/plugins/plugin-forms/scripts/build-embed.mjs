#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const ui = path.dirname(createRequire(import.meta.url).resolve('@frogbotai/ui/styles.css'));

const sheets = [
  'layers.css',
  'payload-tokens.css',
  'theme.css',
  'reset.css',
  'base.css',
  'components/button.css',
  'components/checkbox.css',
  'components/input.css',
  'components/label.css',
  'components/radio-group.css',
  'components/select.css',
  'components/textarea.css',
  'forms/form.css',
];

const results = await Promise.all([
  build({
    entryPoints: [path.join(root, 'src', 'embed', 'client.tsx')],
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2022',
    jsx: 'automatic',
    minify: true,
    legalComments: 'none',
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
  }),
  build({
    stdin: {
      contents: sheets.map((file) => `@import ${JSON.stringify(`./${file}`)};`).join('\n'),
      loader: 'css',
      resolveDir: ui,
    },
    bundle: true,
    write: false,
    minify: true,
    loader: { '.woff2': 'empty' },
    logLevel: 'warning',
  }),
]);

const [script, styles] = results.map(({ outputFiles }) => outputFiles[0].text);

await writeFile(
  path.join(root, 'dist', 'embed', 'bundle.js'),
  `export const bundle = ${JSON.stringify({ 'form.js': script, 'form.css': styles })};\n`,
);
