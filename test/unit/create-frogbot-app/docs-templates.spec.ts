import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { applyReadme } from '../../../packages/create-frogbot-app/src/lib/readme.js';
import { TEMPLATES } from '../../../packages/create-frogbot-app/src/templates.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const names = TEMPLATES.map(({ name }) => name);
const roots: string[] = [];

const DOCS = [
  'README.md',
  'docs/index.mdx',
  'docs/getting-started/installation.mdx',
  'docs/getting-started/templates.mdx',
  'docs/snippets/templates-table.mdx',
];

function read(file: string): string {
  return fs.readFileSync(path.join(repoRoot, file), 'utf8');
}

function skillFiles(dir = 'skills/frogbot'): string[] {
  return fs.readdirSync(path.join(repoRoot, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = path.posix.join(dir, entry.name);

    if (entry.isDirectory()) return skillFiles(file);

    return entry.name.endsWith('.md') ? [file] : [];
  });
}

function templateFlags(text: string): string[] {
  return [...text.matchAll(/(?:--template|-t)[ =]["']?([a-z][\w-]*)/g)].map((match) => match[1]);
}

function templateMentions(text: string): string[] {
  return [...text.matchAll(/`([a-z][\w-]*)`(?:,? and `([a-z][\w-]*)`)? templates?\b/g)].flatMap(
    (match) => match.slice(1).filter(Boolean),
  );
}

function templateRowNames(text: string): string[] {
  const row = text.split('\n').find((line) => line.startsWith('| `--template`'));

  if (!row) return [];

  const choice = row.split('|')[2];

  return [...choice.matchAll(/`([a-z][\w-]*)` for /g)].map((match) => match[1]);
}

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('docs name only real templates', () => {
  it.each([...DOCS, ...skillFiles()])('%s', (file) => {
    const text = read(file);

    for (const name of [
      ...templateFlags(text),
      ...templateRowNames(text),
      ...templateMentions(text),
    ]) {
      expect(names, `${file} names template "${name}"`).toContain(name);
    }
  });

  it("finds the names in FIRST-APP's --template row", () => {
    expect(templateRowNames(read('skills/frogbot/reference/FIRST-APP.md'))).toEqual(
      expect.arrayContaining(['crm', 'asana', 'blank']),
    );
  });

  it('the README starts every template with its command', () => {
    const flags = templateFlags(read('README.md'));

    for (const name of names) expect(flags).toContain(name);
  });
});

describe('template READMEs with --ai none', () => {
  const optionalAI = TEMPLATES.filter(({ defaultAI }) => !defaultAI).map(({ name }) => name);

  it.each(optionalAI)('%s describes no agent', (name) => {
    const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'frogbot-readme-'));
    roots.push(dest);

    fs.copyFileSync(
      path.join(repoRoot, 'templates', name, 'README.md'),
      path.join(dest, 'README.md'),
    );

    applyReadme(dest, { ai: 'none', packageManager: 'npm' });

    const readme = fs.readFileSync(path.join(dest, 'README.md'), 'utf8');

    expect(readme).not.toMatch(/assistant|src\/agents|<!--/);
  });
});
