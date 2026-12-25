#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';

import { headingAnchors, withoutCode } from './lib/markdown.mjs';

const root = path.resolve(process.argv[2] ?? 'docs');
const repoRoot = path.resolve(process.argv[3] ?? path.dirname(root));
const repoFiles = ['CONTRIBUTING.md', 'CLAUDE.md']
  .map((name) => path.join(repoRoot, name))
  .filter((file) => fs.existsSync(file));

const configFile = path.join(root, 'docs.json');
const failures = [];

function flattenPages(items, pages = []) {
  for (const item of items ?? []) {
    if (typeof item === 'string') pages.push(item.replace(/^\//, '').replace(/\.mdx$/, ''));
    else flattenPages(item.pages, pages);
  }

  return pages;
}

const anchorsByFile = new Map();

function anchorsOf(file) {
  if (!anchorsByFile.has(file)) {
    anchorsByFile.set(file, headingAnchors(fs.readFileSync(file, 'utf8')));
  }

  return anchorsByFile.get(file);
}

function lineAt(source, index) {
  return source.slice(0, index).split('\n').length;
}

function extractTargets(source) {
  const text = withoutCode(source);
  const targets = [];
  const patterns = [
    {
      image: false,
      regex: /(?<!!)\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+["'][^"']*["'])?\s*\)/gs,
    },
    { image: true, regex: /!\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+["'][^"']*["'])?\s*\)/gs },
    { image: false, regex: /^\s*\[[^\]]+\]:\s*(?:<([^>]+)>|([^\s]+))/gm },
    { image: false, regex: /\bhref\s*=\s*["']([^"']+)["']/gs },
    { image: true, regex: /\b(?:src|image)\s*=\s*["']([^"']+)["']/gs },
    { image: false, regex: /\bhref\s*=\s*\{\s*["']([^"']+)["']\s*\}/gs },
    { image: true, regex: /\b(?:src|image)\s*=\s*\{\s*["']([^"']+)["']\s*\}/gs },
    { image: false, regex: /\bhref\s*=\s*([^\s"'={}<>`]+)/gs },
    { image: true, regex: /\b(?:src|image)\s*=\s*([^\s"'={}<>`]+)/gs },
  ];

  for (const { image, regex } of patterns) {
    for (const match of text.matchAll(regex)) {
      const target = match.slice(1).find(Boolean);

      targets.push({ image, line: lineAt(text, match.index), target });
    }
  }

  return targets;
}

function normalizeTarget(target, sourceId) {
  if (target.startsWith('#') || /^(?:mailto|tel):/i.test(target)) return;

  let pathname = target;

  if (/^https?:\/\//i.test(target)) {
    const url = new URL(target);

    if (url.hostname !== 'docs.frogbot.ai') return;

    pathname = `${url.pathname}${url.search}${url.hash}`;
  } else if (/^[a-z][a-z\d+.-]*:/i.test(target) || target.startsWith('//')) {
    return;
  }

  pathname = decodeURIComponent(pathname.split(/[?#]/, 1)[0]);

  if (pathname === '/') return { id: 'index', path: root };

  const sourceDirectory = path.dirname(path.join(root, `${sourceId}.mdx`));
  const resolved = pathname.startsWith('/')
    ? path.resolve(root, `.${pathname}`)
    : path.resolve(sourceDirectory, pathname);

  const relative = path.relative(root, resolved);

  if (relative.startsWith('..') || path.isAbsolute(relative)) return { escaped: true };

  return {
    id: relative
      .split(path.sep)
      .join('/')
      .replace(/\.(?:md|mdx)$/, '')
      .replace(/\/$/, ''),
    path: resolved,
  };
}

function report(file, line, target) {
  failures.push(`${path.relative(process.cwd(), file)}:${line}: ${target}`);
}

let config;

try {
  config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
} catch (error) {
  console.error(`${path.relative(process.cwd(), configFile)}: ${error.message}`);
  console.error('\n[check-docs-links] FAIL - unable to read docs navigation.');
  process.exit(1);
}

const tabOf = new Map();

for (const { tab, groups } of config.navigation?.tabs ?? []) {
  for (const id of flattenPages(groups)) {
    if (tabOf.has(id)) failures.push(`docs.json: ${id} is listed twice`);

    if (!fs.existsSync(path.join(root, `${id}.mdx`))) {
      failures.push(`docs.json: missing page: ${id}`);
    }

    if (id.startsWith('dojo/') && tab !== 'Dojo') {
      failures.push(`docs.json: ${id} belongs in the Dojo tab`);
    }

    tabOf.set(id, tab);
  }
}

function canLink(from, to) {
  if (!tabOf.has(to)) return false;

  return tabOf.get(from) !== 'General' || tabOf.get(to) === 'General' || to.startsWith('dojo/');
}

const pages = fs
  .globSync('**/*.mdx', { cwd: root, exclude: ['snippets/**'] })
  .map((file) => file.replace(/\.mdx$/, ''))
  .sort();

for (const id of pages) {
  const file = path.join(root, `${id}.mdx`);

  if (!tabOf.has(id)) failures.push(`docs.json: unlisted page: ${id}`);

  for (const { image, line, target } of extractTargets(fs.readFileSync(file, 'utf8'))) {
    const normalized = normalizeTarget(target, id);

    if (!normalized) continue;

    if (normalized.escaped) {
      report(file, line, target);
      continue;
    }

    if (image) {
      if (!fs.existsSync(normalized.path) || fs.statSync(normalized.path).isDirectory()) {
        report(file, line, target);
      }

      continue;
    }

    const index = `${normalized.id}/index`;

    if (!canLink(id, tabOf.has(index) ? index : normalized.id)) report(file, line, target);
  }
}

for (const file of repoFiles) {
  for (const { line, target } of extractTargets(fs.readFileSync(file, 'utf8'))) {
    if (target.startsWith('~') || target.startsWith('//') || /^[a-z][a-z\d+.-]*:/i.test(target)) {
      continue;
    }

    const [pathname, anchor = ''] = target.split('#', 2).map((part) => decodeURIComponent(part));
    const local = pathname.split('?', 1)[0];
    let destination = file;

    if (local.startsWith('/')) destination = path.join(repoRoot, local);
    else if (local !== '') destination = path.resolve(path.dirname(file), local);

    if (!fs.existsSync(destination)) {
      report(file, line, target);
      continue;
    }

    if (
      anchor !== '' &&
      destination.endsWith('.md') &&
      fs.statSync(destination).isFile() &&
      !anchorsOf(destination).has(anchor)
    ) {
      report(file, line, target);
    }
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(failure);

  console.error(`\n[check-docs-links] FAIL - ${failures.length} issue(s) found.`);
  process.exit(1);
}

console.log(
  `[check-docs-links] OK - ${pages.length} pages and ${repoFiles.length} repo files scanned.`,
);
