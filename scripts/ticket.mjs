#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createConnection } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkCommitMessage, TYPES } from './commit-msg.mjs';
import {
  affectedSet,
  docsOnly,
  formatList,
  formatUncovered,
  groupSize,
  landGates,
  levelReached,
  verifyGroups,
} from './lib/affected.mjs';
import { ISSUE_TICKET, recordDecisions, REPLY_USAGE, ticketKey } from './lib/decisions.mjs';
import { flakyRetry } from './lib/flaky.mjs';
import {
  FINDING_REPOS,
  findingIssue,
  findingProblem,
  findingRefusal,
  parseFinding,
} from './lib/found.mjs';
import { acquireSlot, LAND_LOCK } from './lib/slot.mjs';
import { readSessions, statsRows, summarize } from './lib/stats.mjs';
import { runGroups, verifyInputs, worktreePatchId } from './lib/verify.mjs';

export const FULL_TIER = [
  '**/migrations/**',
  '*/*/src/collections/config/**',
  '*/*/src/jobs/**',
  '*/*/src/uploads/**',
  '**/access.ts',
  '**/access/**',
  '**/*Access.ts',
  'packages/storage-*/**',
  '*/*/src/exports/**',
];

export const BASE_GATES = ['check --full', 'test:unit', 'test:ui'];

export const DEFAULT_REPO = 'frogbot';

export const REPOS = {
  frogbot: { dir: null, prefix: 'frogbot-ticket', issues: ['frogbot'], gates: null },
  sidekick: {
    dir: 'sidekick',
    prefix: 'sidekick-ticket',
    issues: ['sidekick', 'frogbot'],
    gates: ['check', 'test:unit', 'test:e2e'],
  },
  platform: {
    dir: 'platform',
    prefix: 'platform-ticket',
    issues: ['platform'],
    gates: ['check', 'test:unit', 'test:int'],
  },
};

export const WORKTREES = 'frogbot-worktrees';

export const LAND = 'land';

export const VERIFY = 'verify';

export const LEDGER_COLUMNS = ['ticket', 'patch-id', 'level', 'evidence', 'verifier', 'ts'];

const PASS_LEVELS = ['typecheck', 'unit', 'int', 'ui'];

const PROCESS_DIR = path.join('.idea', '_process');

const TICKETS_DIR = path.join(PROCESS_DIR, 'tickets');

const LEDGER = path.join(PROCESS_DIR, 'ledger.tsv');

const TAIL_LINES = 20;

const MAIN = 'main';

const DEFAULT_TYPE = 'feat';

const FOUND_USAGE = `pnpm ticket found [--repo ${FINDING_REPOS.join('|')}] [--source <command>] [--noticed] <<'EOF' <kind> · <area> · <text> EOF`;

const USAGE =
  'usage: pnpm ticket new <slug> [--repo <repo>] [--type <type>] | new <n> [--type <type>] | new --issue <repo>#<n> [--type <type>] | land <n> | status [--batch <n>] | stats [--batch <n>] | found [--repo <repo>] [--source <command>] [--noticed] (row on stdin) | decisions (owner replies on stdin) | verify [--list]';

const ENV = { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' };

const HEADER = /(?:^|\s·\s)Batch:/;

const DEPENDS = /^\d+(?:\s*,\s*\d+)*$/;

const BATCH = /^(?:\d+|none|deferred)$/;

const FOLDER = /^ticket(\d+)_(.+)$/;

const KEYED_FOLDER = new RegExp(`^(${ISSUE_TICKET})_(.+)$`);

const TICKET_KEY = /^(\d+)([a-z])?$/i;

const REPO_NAMES = Object.keys(REPOS).join('|');

const ISSUE_KEY = new RegExp(`^(${REPO_NAMES})-(\\d+)$`);

const ISSUE_REF = new RegExp(`^(${REPO_NAMES})#(\\d+)$`);

const SLUG = /^[a-z][a-z0-9_]*$/;

const GITHUB_OWNER = 'frogbotai';

const BRANCH_TICKET = new RegExp(`(?:^|/)ticket-?(?:(${REPO_NAMES})-)?(\\d+)([a-z])?(?=-|$)`, 'i');

const WORKTREE_TICKET = new RegExp(
  `(?:${Object.values(REPOS)
    .map(({ prefix }) => prefix)
    .join('|')})(?:-(${REPO_NAMES})-)?(\\d+)([a-z])?$`,
  'i',
);

const REFLOG_MERGE = /^([0-9a-f]+) merge (\S+):/;

const BANG = /^(\w+(?:\([^)]*\))?)(!?):/;

const BREAKING = /^BREAKING[ -]CHANGE: /;

const FOOTER = /^(?:[\w-]+: |[\w-]+ #)/;

function number(text) {
  return /^\d+$/.test(text ?? '') ? Number(text) : null;
}

export function parseArgs(argv) {
  const [command, ...rest] = argv[0] === '--' ? argv.slice(1) : argv;
  const options = { command };
  const positional = [];

  for (let index = 0; index < rest.length; index++) {
    const arg = rest[index];

    if (arg === '--list') {
      options.list = true;
      continue;
    }

    if (arg === '--noticed') {
      options.noticed = true;
      continue;
    }

    const flag = {
      '--type': 'type',
      '--batch': 'batch',
      '--source': 'source',
      '--repo': 'repo',
      '--issue': 'issue',
    }[arg];

    if (!flag) {
      if (arg.startsWith('-')) return { error: `unknown argument "${arg}"` };

      positional.push(arg);
      continue;
    }

    const value = rest[++index];

    if (value === undefined) return { error: `${arg} needs a value` };

    options[flag] = value;
  }

  const allowed = {
    new: { ticket: false, flags: ['type', 'repo', 'issue'], optional: true },
    land: { ticket: true, flags: [] },
    status: { ticket: false, flags: ['batch'] },
    stats: { ticket: false, flags: ['batch'] },
    found: { ticket: false, stdin: true, flags: ['source', 'repo', 'noticed'] },
    decisions: { ticket: false, flags: [] },
    verify: { ticket: false, flags: ['list'] },
  }[command];

  if (!allowed) return { error: command ? `unknown command "${command}"` : 'no command' };

  const extra = Object.keys(options).find(
    (key) => key !== 'command' && !allowed.flags.includes(key),
  );

  if (extra) return { error: `${command} takes no --${extra}` };

  if (command === 'new') {
    if (options.issue !== undefined) {
      const ref = ISSUE_REF.exec(options.issue);

      if (!ref) return { error: `--issue "${options.issue}" is not <repo>#<n>, like frogbot#212` };

      if (positional.length > 0 || options.repo) {
        return { error: 'new --issue takes no slug or --repo' };
      }

      options.key = `${ref[1]}-${ref[2]}`;
    } else if (positional.length !== 1) {
      return { error: 'new needs a slug, a ticket number or --issue <repo>#<n>' };
    } else if (ISSUE_KEY.test(positional[0])) {
      options.key = positional[0];
      options.issue = positional[0];
    } else if (TICKET_KEY.test(positional[0])) {
      const key = TICKET_KEY.exec(positional[0]);

      options.ticket = Number(key[1]);

      if (key[2]) options.part = key[2].toLowerCase();
    } else if (SLUG.test(positional[0])) {
      options.slug = positional[0];
      options.repo ??= DEFAULT_REPO;

      if (!Object.hasOwn(REPOS, options.repo)) {
        return { error: `--repo "${options.repo}" is not one of ${Object.keys(REPOS).join(', ')}` };
      }
    } else {
      return { error: `"${positional[0]}" is not a slug like add_thing or a ticket number` };
    }

    positional.length = 0;
  } else if (positional.length !== (allowed.ticket ? 1 : 0)) {
    return {
      error: allowed.ticket
        ? `${command} needs one ticket number`
        : allowed.stdin
          ? `${command} reads its row from stdin, not an argument: ${FOUND_USAGE}`
          : `${command} takes no arguments`,
    };
  }

  if (allowed.ticket) {
    const key = TICKET_KEY.exec(positional[0]);

    if (!key) return { error: `"${positional[0]}" is not a ticket number` };

    options.ticket = Number(key[1]);

    if (key[2]) options.part = key[2].toLowerCase();
  }

  if (command === 'new') {
    options.type ??= DEFAULT_TYPE;

    if (!TYPES.includes(options.type)) {
      return { error: `--type "${options.type}" is not one of ${TYPES.join(', ')}` };
    }
  }

  if (options.batch !== undefined) {
    if (!BATCH.test(options.batch)) return { error: `--batch "${options.batch}" is not a batch` };

    options.batch = number(options.batch) ?? options.batch;
  }

  return options;
}

export function parseHeader(text) {
  const lines = text.split(/\r?\n/);
  const index = lines.findIndex((line) => HEADER.test(line));

  if (index === -1) return null;

  const fields = new Map(
    lines[index].split(' · ').map((part) => {
      const colon = part.indexOf(':');

      return colon === -1
        ? [part.trim(), '']
        : [part.slice(0, colon).trim(), part.slice(colon + 1).trim()];
    }),
  );

  const depends = fields.get('Depends on');
  const batch = fields.get('Batch');
  const repo = fields.get('Repo') ?? DEFAULT_REPO;
  const problems = [];

  if (depends === undefined) problems.push('missing "Depends on:"');
  else if (depends !== 'none' && !DEPENDS.test(depends)) {
    problems.push(`Depends on: "${depends}" is not none or ticket numbers like 215, 216`);
  }

  if (!BATCH.test(batch)) problems.push(`Batch: "${batch}" is not a number, none or deferred`);

  if (!Object.hasOwn(REPOS, repo)) {
    problems.push(`Repo: "${repo}" is not one of ${Object.keys(REPOS).join(', ')}`);
  }

  return {
    line: index + 1,
    depends: depends && DEPENDS.test(depends) ? depends.split(',').map(Number) : [],
    batch: number(batch) ?? batch,
    repo,
    problems,
  };
}

function statusLine(text) {
  return /^Status:\s*(.*)$/m.exec(text ?? '')?.[1].trim() ?? '';
}

export function stageOf({ research, spec, plan, implement, landed }) {
  if (landed) return 'landed';

  if (implement) return 'implement';

  if (plan != null) return /^Go \(.+\)$/.test(statusLine(plan)) ? 'go' : 'plan draft';

  if (spec != null) {
    return /^Approved \(.+\)$/.test(statusLine(spec)) ? 'spec approved' : 'spec draft';
  }

  return research ? 'research' : 'issue';
}

function splitOutside(text, separators) {
  const parts = [''];
  let depth = 0;

  for (const char of text) {
    if (char === '{') depth++;
    if (char === '}') depth--;

    if (depth === 0 && separators.includes(char)) parts.push('');
    else parts[parts.length - 1] += char;
  }

  return parts;
}

export function expandBraces(glob) {
  const match = /\{([^{}]*)\}/.exec(glob);

  if (!match) return [glob];

  const before = glob.slice(0, match.index);
  const after = glob.slice(match.index + match[0].length);

  return match[1].split(',').flatMap((option) => expandBraces(`${before}${option}${after}`));
}

function itemPaths(item) {
  const bare = item.replace(/\s*\([^()]*\)/g, '');
  const quoted = [...bare.matchAll(/`([^`]+)`/g)].map(([, text]) => text);
  const raw = quoted.length > 0 ? quoted : splitOutside(bare, ',;');

  return raw
    .map((text) => text.trim())
    .filter((text) => text && !/\s/.test(text))
    .flatMap(expandBraces);
}

export function parseTouches(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => /^touches:/.test(line));

  if (start === -1) return [];

  const inline = lines[start].slice('touches:'.length).trim();

  if (inline) return splitOutside(inline.replace(/^\[|\]$/g, ''), ',').flatMap(itemPaths);

  const items = [];

  for (const line of lines.slice(start + 1)) {
    const item = /^\s*[-*]\s+(.*)$/.exec(line);

    if (item) items.push(item[1]);
    else if (items.length > 0 && /^\s{2,}\S/.test(line)) {
      items[items.length - 1] += ` ${line.trim()}`;
    } else if (line.trim() !== '') break;
  }

  return items.flatMap(itemPaths);
}

export function globToRegExp(glob) {
  let source = '';

  for (let index = 0; index < glob.length; index++) {
    const char = glob[index];

    if (char === '*' && glob[index + 1] === '*') {
      index++;

      if (glob[index + 1] === '/') {
        index++;
        source += '(?:.*/)?';
      } else source += '.*';
    } else if (char === '*') source += '[^/]*';
    else if (char === '?') source += '[^/]';
    else source += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }

  return new RegExp(`^${source}$`);
}

export function matchesGlob(file, glob) {
  return globToRegExp(glob.endsWith('/') ? `${glob}**` : glob).test(file);
}

export function tierOf(touches) {
  if (touches == null) return '—';

  return touches.some((file) => FULL_TIER.some((glob) => matchesGlob(file, glob)))
    ? 'full'
    : 'light';
}

export function overlaps(a, b) {
  return a === b || matchesGlob(a, b) || matchesGlob(b, a);
}

export function lanes(tickets) {
  const parent = new Map(tickets.map(({ number: n }) => [n, n]));

  const root = (n) => (parent.get(n) === n ? n : root(parent.get(n)));

  const join = (a, b) => {
    const [low, high] = [root(a), root(b)].sort((x, y) => x - y);

    parent.set(high, low);
  };

  for (const [index, ticket] of tickets.entries()) {
    for (const dependency of ticket.depends) {
      if (parent.has(dependency)) join(ticket.number, dependency);
    }

    for (const other of tickets.slice(index + 1)) {
      const shared = ticket.touches.some((a) => other.touches.some((b) => overlaps(a, b)));

      if (shared) join(ticket.number, other.number);
    }
  }

  const roots = [...new Set(tickets.map(({ number: n }) => root(n)))].sort((a, b) => a - b);
  const name = (index) => (index < 26 ? String.fromCharCode(65 + index) : String(index + 1));

  return new Map(tickets.map(({ number: n }) => [n, name(roots.indexOf(root(n)))]));
}

export function slugOf(folder) {
  return FOLDER.exec(folder)[2].replaceAll('_', '-');
}

export function branchName({ type, ticket, slug }) {
  return `${type}/ticket-${ticket}-${slug}`;
}

export function repoCheckout(main, repo = DEFAULT_REPO) {
  const { dir } = REPOS[repo];

  return dir ? path.join(path.dirname(main), dir) : main;
}

export function worktreePath(main, ticket, repo = DEFAULT_REPO) {
  return path.join(
    path.dirname(path.dirname(main)),
    WORKTREES,
    `${REPOS[repo].prefix}${typeof ticket === 'string' && ISSUE_KEY.test(ticket) ? '-' : ''}${ticket}`,
  );
}

export function repoGates(gates, scripts) {
  return gates.filter((gate) => Object.hasOwn(scripts, gate.split(' ')[0]));
}

export function repoGroups(gates) {
  const levels = { check: 'typecheck', 'test:unit': 'unit', 'test:int': 'int' };

  return gates.map((gate) => ({
    group: gate,
    level: levels[gate] ?? null,
    commands: [['pnpm', ...gate.split(' ')]],
  }));
}

function oldNumber(match) {
  return match && !match[1] ? Number(match[2]) : null;
}

export function ticketOfBranch(branch) {
  return oldNumber(BRANCH_TICKET.exec(branch ?? ''));
}

export function ticketOfWorktree({ path: dir, branch }) {
  return oldNumber(WORKTREE_TICKET.exec(dir)) ?? ticketOfBranch(branch);
}

export function ticketKeyOf({ ticket, part }) {
  return `${ticket}${part ?? ''}`;
}

function keyOf(match) {
  if (!match) return null;

  if (match[1]) return `${match[1].toLowerCase()}-${match[2]}`;

  return ticketKeyOf({ ticket: Number(match[2]), part: match[3]?.toLowerCase() });
}

export function keyOfWorktree({ path: dir, branch }) {
  return keyOf(WORKTREE_TICKET.exec(dir)) ?? keyOf(BRANCH_TICKET.exec(branch ?? ''));
}

export function verifyKey({ root, home, branch, remote }) {
  return root === home && !remote ? null : keyOfWorktree({ path: root, branch });
}

function realPath(dir) {
  return existsSync(dir) ? realpathSync(dir) : dir;
}

export function repoAt(main, home) {
  const real = realPath(home);

  return Object.keys(REPOS).find((repo) => realPath(repoCheckout(main, repo)) === real) ?? null;
}

export function ticketFolders(names, { ticket, repo }) {
  if (ISSUE_KEY.test(String(ticket))) return names.filter((name) => name.startsWith(`${ticket}_`));

  const prefixes = [
    ...REPOS[repo].issues.map((owner) => `${owner}-${ticket}_`),
    `ticket${ticket}_`,
  ];

  for (const prefix of prefixes) {
    const matches = names.filter((name) => name.startsWith(prefix));

    if (matches.length > 0) return matches;
  }

  return [];
}

export function issueFolder({ repo, issue, slug }) {
  return `${repo}-${issue}_${slug}`;
}

export function parseIssueUrl(text) {
  const match = /github\.com\/[^/\s]+\/([^/\s]+)\/issues\/(\d+)/.exec(text ?? '');

  return match && Object.hasOwn(REPOS, match[1])
    ? { repo: match[1], issue: Number(match[2]) }
    : null;
}

export function parseWorktrees(porcelain) {
  return porcelain
    .split(/\n\n+/)
    .filter((block) => block.startsWith('worktree '))
    .map((block) => {
      const fields = Object.fromEntries(
        block.split('\n').map((line) => {
          const space = line.indexOf(' ');

          return space === -1 ? [line, ''] : [line.slice(0, space), line.slice(space + 1)];
        }),
      );

      return {
        path: fields.worktree,
        branch: fields.branch?.replace(/^refs\/heads\//, '') ?? null,
      };
    });
}

export function parseReflogMerges(text) {
  return text.split('\n').flatMap((line) => {
    const match = REFLOG_MERGE.exec(line);

    return match ? [{ sha: match[1], branch: match[2] }] : [];
  });
}

export function ticketGit(ticket, { branches, merged, worktrees, landed }) {
  const own = branches.filter((branch) => ticketOfBranch(branch) === ticket);
  const worktree = worktrees.find((tree) => ticketOfWorktree(tree) === ticket) ?? null;
  const branch = own.includes(worktree?.branch) ? worktree.branch : (own[0] ?? null);
  const isMerged = branch ? merged.includes(branch) : null;
  const wasLanded = landed.some((name) => keyOf(BRANCH_TICKET.exec(name)) === String(ticket));

  return {
    branch,
    worktree: worktree?.path ?? null,
    merged: isMerged,
    landed: wasLanded && (branch === null || isMerged),
  };
}

export function statusRow({ ticket, header, research, spec, plan, git, counts, lane }) {
  const touches = plan == null ? null : parseTouches(plan);
  const implement = Boolean(git.branch || git.worktree);

  return {
    ticket: String(ticket),
    repo: header.repo ?? DEFAULT_REPO,
    stage: stageOf({ research, spec, plan, implement, landed: git.landed }),
    tier: tierOf(touches),
    depends: header.depends.length > 0 ? header.depends.join(', ') : 'none',
    lane,
    branch: git.branch ?? '—',
    worktree: git.worktree ? 'yes' : 'no',
    'ahead/behind': counts ? `+${counts.ahead} -${counts.behind}` : '—',
    merged: git.merged === null ? '—' : git.merged ? 'yes' : 'no',
  };
}

export function formatTable(rows) {
  if (rows.length === 0) return [];

  const columns = Object.keys(rows[0]);
  const widths = columns.map((column) =>
    Math.max(column.length, ...rows.map((row) => row[column].length)),
  );

  const line = (cells) =>
    cells
      .map((cell, index) => cell.padEnd(widths[index]))
      .join('  ')
      .trimEnd();

  return [line(columns), ...rows.map((row) => line(columns.map((column) => row[column])))];
}

export function parseLedger(text) {
  return text
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.startsWith(`${LEDGER_COLUMNS[0]}\t`))
    .map((line) => {
      const [ticket, patchId, level, evidence, verifier, ts] = line.split('\t');

      return { ticket, patchId, level, evidence, verifier, ts };
    });
}

export function ledgerLine({ ticket, patchId, level, evidence, verifier, ts }) {
  return [ticket, patchId, level, evidence, verifier, ts]
    .map((field) => String(field).replace(/[\t\n]+/g, ' '))
    .join('\t');
}

export function hasTesterRow(rows, { ticket, patchId, worker }) {
  return rows.some(
    (row) =>
      row.ticket === String(ticket) &&
      row.patchId === patchId &&
      PASS_LEVELS.includes(row.level) &&
      row.verifier !== worker &&
      row.verifier !== LAND,
  );
}

export function landLevel(gates) {
  if (gates.includes('test:int:sqlite') || gates.includes('test:int')) return 'int';

  return gates.includes('test:unit') ? 'unit' : 'typecheck';
}

function splitMessage(text) {
  const [subject, ...rest] = text.trim().split('\n');
  const body = [];
  const breaking = [];
  let footer = false;

  for (const line of rest) {
    if (BREAKING.test(line)) {
      breaking.push(line);
      footer = true;
    } else if (footer && line.trim() && !FOOTER.test(line)) {
      breaking[breaking.length - 1] += `\n${line}`;
    } else {
      footer = false;
      body.push(line);
    }
  }

  return { subject, body: body.join('\n').trim(), breaking };
}

export function squashMessage(messages) {
  const commits = messages.map(splitMessage);
  const breaking = [...new Set(commits.flatMap((commit) => commit.breaking))];
  const broken = breaking.length > 0 || commits.some(({ subject }) => BANG.exec(subject)?.[2]);
  const subject = broken
    ? commits[0].subject.replace(BANG, (_, type) => `${type}!:`)
    : commits[0].subject;

  return `${[subject, ...commits.map(({ body }) => body), breaking.join('\n')].filter(Boolean).join('\n\n')}\n`;
}

export async function untilMainSettles({ head, round, log = console.log }) {
  for (let start = head(); ;) {
    const result = await round();
    const now = head();

    if (now === start) return result;

    log(`${MAIN} moved to ${now.slice(0, 8)}; rebasing and rerunning gates`);
    start = now;
  }
}

export function dependenciesChanged(files) {
  return files.some(
    (file) => file === 'pnpm-lock.yaml' || path.posix.basename(file) === 'package.json',
  );
}

export function installAfterRebase({ files, install }) {
  if (!dependenciesChanged(files)) return { ran: false, ok: true, output: '' };

  const { ok, output } = install();

  return { ran: true, ok, output };
}

export function installAfterLand({ files, checkout, install, log = console.log }) {
  if (!dependenciesChanged(files)) return { ran: false, ok: true };

  const result = install();

  if (!result.ok) {
    log(tail(result.output).join('\n'));

    log(
      `pnpm install failed in ${checkout}; ${MAIN} has landed and stays there, so its node_modules are stale until you run pnpm install --frozen-lockfile there`,
    );
  }

  return { ran: true, ok: result.ok };
}

export const GATE_SERVICES = {
  'test:int:mongo': [{ name: 'MongoDB', profile: 'mongodb', port: 27018 }],
  'test:int:pg': [{ name: 'PostgreSQL', profile: 'postgres', port: 5433 }],
  'test:int:sqlite': [
    { name: 'PostgreSQL', profile: 'postgres', port: 5433 },
    { name: 'Redis', profile: 'redis', port: 6379 },
    { name: 'LocalStack (S3)', profile: 'storage', port: 4566 },
    { name: 'fake-gcs-server', profile: 'storage', port: 4443 },
    { name: 'Azurite', profile: 'storage', port: 10000 },
    { name: 'Vercel Blob emulator', profile: 'storage', port: 3100 },
  ],
};

export function gateServices(gates) {
  return gates.flatMap((gate) => GATE_SERVICES[gate] ?? []);
}

export function dockerUp(services) {
  const profiles = [...new Set(services.map(({ profile }) => profile))];

  return `docker compose -f test/docker-compose.yml ${profiles.map((profile) => `--profile ${profile}`).join(' ')} up -d`;
}

const reachable = ({ port }) =>
  new Promise((resolve) => {
    const socket = createConnection({ host: 'localhost', port, timeout: 1000 });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };

    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });

export async function downServices(gates, isReachable = reachable) {
  const services = gateServices(gates);
  const up = await Promise.all(services.map(isReachable));

  return services.filter((_, index) => !up[index]);
}

export function tail(output, count = TAIL_LINES) {
  return output
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter(Boolean)
    .slice(-count);
}

class Refusal extends Error {}

function refuse(message) {
  throw new Refusal(message);
}

function git(cwd, args, input) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: ENV,
    input,
    maxBuffer: 256 * 1024 * 1024,
  });

  return {
    ok: result.status === 0,
    out: (result.stdout ?? '').trim(),
    err: `${result.stderr ?? ''}${result.error?.message ?? ''}`.trim(),
  };
}

function gitOut(cwd, args) {
  const result = git(cwd, args);

  if (!result.ok) refuse(`git ${args.join(' ')} failed: ${result.err.split('\n')[0]}`);

  return result.out;
}

function lines(text) {
  return text.split('\n').filter(Boolean);
}

function mainCheckout() {
  const scripts = path.dirname(fileURLToPath(import.meta.url));

  return path.dirname(gitOut(scripts, ['rev-parse', '--path-format=absolute', '--git-common-dir']));
}

function repoOf(found) {
  return found.header?.repo ?? DEFAULT_REPO;
}

function presentRepos(main) {
  return Object.keys(REPOS).filter(
    (repo) => repo === DEFAULT_REPO || existsSync(path.join(repoCheckout(main, repo), '.git')),
  );
}

function checkoutOf(main, repo) {
  const checkout = repoCheckout(main, repo);

  if (!presentRepos(main).includes(repo)) refuse(`no ${repo} checkout at ${checkout}`);

  return checkout;
}

function ticketsDir(main) {
  return path.join(main, TICKETS_DIR);
}

function folders(main, { keyed = false } = {}) {
  const dir = ticketsDir(main);

  if (!existsSync(dir)) return [];

  return readdirSync(dir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        (FOLDER.test(entry.name) || (keyed && KEYED_FOLDER.test(entry.name))),
    )
    .map((entry) => entry.name);
}

function readOptional(file) {
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
}

function readTicket(main, folder) {
  const dir = path.join(ticketsDir(main), folder);
  const issue = readOptional(path.join(dir, 'issue.md'));
  const header = issue === null ? null : parseHeader(issue);

  return {
    ticket: ticketKey((FOLDER.exec(folder) ?? KEYED_FOLDER.exec(folder))[1]),
    folder,
    issue: path.relative(main, path.join(dir, 'issue.md')),
    header,
    research: existsSync(path.join(dir, 'step1_research.md')),
    spec: readOptional(path.join(dir, 'step2_spec.md')),
    plan: readOptional(path.join(dir, 'step3_plan.md')),
  };
}

function headerProblems(tickets) {
  return tickets.flatMap(({ issue, header }) =>
    header.problems.map((problem) => `${issue}:${header.line} ${problem}`),
  );
}

function findTicket(main, ticket, checkoutRepo) {
  const matches = checkoutRepo
    ? ticketFolders(folders(main, { keyed: true }), { ticket, repo: checkoutRepo })
    : folders(main).filter((folder) => FOLDER.exec(folder)[1] === String(ticket));

  if (matches.length === 0) {
    const name = ISSUE_KEY.test(String(ticket))
      ? ticket
      : `${checkoutRepo ? `${checkoutRepo}-` : 'ticket'}${ticket}`;

    refuse(`no folder ${TICKETS_DIR}/${name}_<slug>/`);
  }

  if (matches.length > 1) {
    refuse(`ticket ${ticket} has ${matches.length} folders: ${matches.join(', ')}`);
  }

  const found = readTicket(main, matches[0]);
  const problems = found.header ? headerProblems([found]) : [];

  if (problems.length > 0) refuse(problems.join('\n'));

  return found;
}

function branches(main) {
  return lines(gitOut(main, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']));
}

function worktrees(main) {
  return parseWorktrees(gitOut(main, ['worktree', 'list', '--porcelain']));
}

function landedBranches(main) {
  const reflog = git(main, ['reflog', 'show', '--format=%H %gs', MAIN]);

  if (!reflog.ok) return [];

  const seen = new Set();

  return parseReflogMerges(reflog.out).flatMap(({ sha, branch }) => {
    if (seen.has(branch)) return [];

    seen.add(branch);

    return git(main, ['merge-base', '--is-ancestor', sha, MAIN]).ok ? [branch] : [];
  });
}

function duration(ms) {
  return ms < 10_000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms / 1000)}s`;
}

function openLog(main, name) {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:]/g, '-');
  const file = path.join(main, '.idea', 'tmp', `ticket-${name}-${stamp}.log`);

  mkdirSync(path.dirname(file), { recursive: true });
  appendFileSync(file, `pnpm ticket ${process.argv.slice(2).join(' ')}\n`);

  return file;
}

function step(log, label, command, args, cwd) {
  const started = performance.now();

  process.stdout.write(`${label} … `);
  appendFileSync(log, `\n$ ${[command, ...args].join(' ')}  (${cwd})\n`);

  const start = statSync(log).size;
  const fd = openSync(log, 'a');
  const result = spawnSync(command, args, { cwd, env: ENV, stdio: ['ignore', fd, fd] });

  closeSync(fd);

  const output = readFileSync(log).subarray(start).toString('utf8');
  const code = result.status ?? 1;
  const took = duration(performance.now() - started);

  appendFileSync(log, `→ exit ${code} · ${took}\n`);
  console.log(`${code === 0 ? 'ok' : 'failed'} · ${took}`);

  return { ok: code === 0, output };
}

function patchId(cwd) {
  const diff = git(cwd, ['diff', '--no-color', '--no-ext-diff', `${MAIN}...HEAD`]);

  return (
    git(cwd, ['patch-id', '--stable'], diff.out ? `${diff.out}\n` : '').out.split(' ')[0] || null
  );
}

function appendLedger(main, row) {
  const file = path.join(main, LEDGER);

  mkdirSync(path.dirname(file), { recursive: true });

  if (!existsSync(file)) appendFileSync(file, `${LEDGER_COLUMNS.join('\t')}\n`);

  appendFileSync(file, `${ledgerLine({ ...row, ts: new Date().toISOString() })}\n`);
}

function readLedger(main) {
  return parseLedger(readOptional(path.join(main, LEDGER)) ?? '');
}

function batchTickets(main, options) {
  const tickets = folders(main)
    .map((folder) => readTicket(main, folder))
    .filter(({ header }) => header);

  const problems = headerProblems(tickets);

  if (problems.length > 0) refuse(problems.join('\n'));

  const numbered = tickets
    .map(({ header }) => header.batch)
    .filter((value) => typeof value === 'number');

  if (options.batch === undefined && numbered.length === 0) {
    refuse('no ticket has a numbered Batch:');
  }

  const batch = options.batch ?? Math.max(...numbered);

  const selected = tickets
    .filter(({ header }) => header.batch === batch)
    .sort((a, b) => a.ticket - b.ticket);

  if (selected.length === 0) refuse(`no ticket has Batch: ${batch}`);

  return selected;
}

function repoState(checkout) {
  return {
    branches: branches(checkout),
    merged: lines(gitOut(checkout, ['branch', '--merged', MAIN, '--format=%(refname:short)'])),
    worktrees: worktrees(checkout),
    landed: landedBranches(checkout),
  };
}

const NO_STATE = { branches: [], merged: [], worktrees: [], landed: [] };

function commandStatus(main, options) {
  const selected = batchTickets(main, options);
  const present = presentRepos(main);
  const states = new Map(
    Object.keys(REPOS).map((repo) => [
      repo,
      present.includes(repo) ? repoState(repoCheckout(main, repo)) : NO_STATE,
    ]),
  );

  const laneOf = lanes(
    selected.map(({ ticket, header, plan }) => ({
      number: ticket,
      depends: header.depends,
      touches: (plan == null ? [] : parseTouches(plan)).map((file) =>
        header.repo === DEFAULT_REPO ? file : `${header.repo}:${file}`,
      ),
    })),
  );

  const rows = selected.map((ticket) => {
    const ticketState = ticketGit(ticket.ticket, states.get(ticket.header.repo));
    const counts = ticketState.branch
      ? gitOut(repoCheckout(main, ticket.header.repo), [
          'rev-list',
          '--left-right',
          '--count',
          `${MAIN}...${ticketState.branch}`,
        ])
          .split(/\s+/)
          .map(Number)
      : null;

    return statusRow({
      ...ticket,
      git: ticketState,
      counts: counts && { behind: counts[0], ahead: counts[1] },
      lane: laneOf.get(ticket.ticket),
    });
  });

  console.log(formatTable(rows).join('\n'));
}

export function commandDecisions(
  main,
  {
    date = new Date().toLocaleDateString('en-CA'),
    input = process.stdin.isTTY ? '' : readFileSync(0, 'utf8'),
  } = {},
) {
  const tickets = folders(main, { keyed: true }).map((folder) => readTicket(main, folder));
  const dir = path.join(main, PROCESS_DIR);
  const { messages, problems } = recordDecisions(dir, tickets, date, input);

  if (problems.length > 0) refuse(`nothing written:\n${problems.join('\n')}\n${REPLY_USAGE}`);

  console.log(messages.join('\n'));
}

function commandStats(main, options) {
  const tickets = new Set(batchTickets(main, options).map(({ ticket }) => ticket));
  const data = process.env.XDG_DATA_HOME || path.join(process.env.HOME, '.local', 'share');
  const file = path.join(data, 'opencode', 'opencode.db');

  if (!existsSync(file)) refuse(`no OpenCode database at ${file}`);

  const checkouts = Object.keys(REPOS).map((repo) => path.basename(repoCheckout(main, repo)));
  const { sessions, messages } = readSessions(file, { main, tickets, checkouts });
  const summary = summarize({ sessions, messages, ledger: readLedger(main), tickets });

  console.log(formatTable(statsRows(summary)).join('\n'));
}

function commandFound(main, { source, repo = DEFAULT_REPO, noticed = false }) {
  if (process.stdin.isTTY) refuse(`found reads its row from stdin: ${FOUND_USAGE}`);
  if (!FINDING_REPOS.includes(repo)) {
    refuse(`--repo "${repo}" is not one of ${FINDING_REPOS.join(', ')}`);
  }

  const text = readFileSync(0, 'utf8');
  const problem = findingProblem(text);

  if (problem) refuse(`${problem}. Usage: ${FOUND_USAGE}`);

  const finding = parseFinding(text);

  if (!finding) refuse(`the row is not "<kind> · <area> · <text>". Usage: ${FOUND_USAGE}`);

  const refusal = findingRefusal(finding, { source, noticed });

  if (refusal) refuse(`${refusal} Usage: ${FOUND_USAGE}`);

  const { title, body, labels } = findingIssue(finding, source, { noticed });
  const args = [
    'api',
    `repos/frogbotai/${repo}/issues`,
    '-f',
    `title=${title}`,
    '-f',
    `body=${body}`,
  ];

  for (const label of labels) args.push('-f', `labels[]=${label}`);

  const result = spawnSync('gh', args, { encoding: 'utf8' });

  if (result.status !== 0) refuse(`gh could not file the issue: ${result.stderr || result.error}`);

  console.log(JSON.parse(result.stdout).html_url);
}

function setupSteps(repo, dir) {
  if (repo !== DEFAULT_REPO) return [['pnpm install', ['install'], dir]];

  const writeAdapter = `import('../../test/__helpers/shared/db/dbAdapters.ts').then(({ generateDatabaseAdapter }) => generateDatabaseAdapter('sqlite'))`;

  return [
    ['pnpm install', ['install'], dir],
    [
      'test/databaseAdapter.js',
      ['exec', 'tsx', '-e', writeAdapter],
      path.join(dir, 'packages', 'frogbot'),
    ],
    ['pnpm check', ['check'], dir],
  ];
}

function gh(args, input) {
  const result = spawnSync('gh', args, { encoding: 'utf8', env: ENV, input });

  if (result.error || result.status !== 0) {
    refuse(
      `cannot reach GitHub with gh (${(result.error?.message ?? result.stderr ?? '').trim().split('\n')[0] || 'failed'}); nothing was created`,
    );
  }

  return result.stdout.trim();
}

function openIssue({ repo, slug }) {
  const url = gh(
    [
      'issue',
      'create',
      '-R',
      `${GITHUB_OWNER}/${repo}`,
      '--title',
      slug.replaceAll('_', ' '),
      '--body-file',
      '-',
    ],
    '',
  );

  const parsed = parseIssueUrl(url);

  if (!parsed) refuse(`gh issue create returned no issue URL: ${url}`);

  return { ...parsed, url };
}

function issueTicket(main, { slug, repo, key, issue }) {
  const created = issue === undefined ? openIssue({ repo, slug }) : null;
  const ref = created ? `${created.repo}-${created.issue}` : key;
  const [ticketRepo, number] = ISSUE_KEY.exec(ref).slice(1);
  const dir = ticketsDir(main);
  const existing = existsSync(dir)
    ? readdirSync(dir).find((name) => name.startsWith(`${ref}_`))
    : null;

  if (existing) refuse(`ticket ${ref} already has a folder: ${existing}`);

  const title =
    slug ??
    gh(['api', `repos/${GITHUB_OWNER}/${ticketRepo}/issues/${number}`, '--jq', '.title'])
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48);

  const url = created?.url ?? `https://github.com/${GITHUB_OWNER}/${ticketRepo}/issues/${number}`;
  const folder = issueFolder({ repo: ticketRepo, issue: number, slug: title || 'ticket' });

  mkdirSync(path.join(dir, folder), { recursive: true });
  appendFileSync(path.join(dir, folder, 'step1_research.md'), `Issue: ${url}\n`);

  console.log(`ticket ${ref}: ${path.relative(main, path.join(dir, folder))}`);

  return { key: ref, repo: ticketRepo, slug: (title || 'ticket').replaceAll('_', '-') };
}

function commandNew(main, options) {
  if (options.slug !== undefined || options.key !== undefined) {
    const made = issueTicket(main, options);

    if (process.env.CLAUDE_CODE_REMOTE === 'true') return;

    return startWorktree(main, { ...made, type: options.type });
  }

  const { ticket, part, type } = options;
  const found = findTicket(main, ticket);

  return startWorktree(main, {
    key: ticketKeyOf({ ticket, part }),
    repo: repoOf(found),
    slug: slugOf(found.folder),
    type,
  });
}

function startWorktree(main, { key, repo, slug, type }) {
  const checkout = checkoutOf(main, repo);
  const branch = branchName({ type, ticket: key, slug });
  const dir = worktreePath(main, key, repo);

  if (git(checkout, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]).ok) {
    refuse(`branch ${branch} already exists`);
  }

  if (existsSync(dir)) refuse(`${dir} already exists`);

  const added = git(checkout, ['worktree', 'add', '-b', branch, dir, MAIN]);

  if (!added.ok) refuse(`git worktree add failed: ${added.err.split('\n').at(-1)}`);

  console.log(`worktree ${dir} on ${branch}`);

  const log = openLog(main, key);

  for (const [label, args, cwd] of setupSteps(repo, dir)) {
    const result = step(log, label, 'pnpm', args, cwd);

    if (!result.ok) {
      console.log(tail(result.output).join('\n'));
      refuse(`${label} failed in the new worktree; full log: ${path.relative(main, log)}`);
    }
  }
}

function markdownReaders(dir) {
  return lines(gitOut(dir, ['ls-files', 'test/unit'])).map((file) => ({
    file,
    text: readFileSync(path.join(dir, file), 'utf8'),
  }));
}

function packageScripts(dir) {
  return JSON.parse(readOptional(path.join(dir, 'package.json')) ?? '{}').scripts ?? {};
}

function gatesOf({ repo, dir, files }) {
  const { gates } = REPOS[repo];

  if (gates) return repoGates(gates, packageScripts(dir));

  return landGates({
    base: BASE_GATES,
    files,
    specs: docsOnly(files) ? markdownReaders(dir) : [],
  });
}

async function landRound({ main, repo, found, key, dir, branch }) {
  const base = gitOut(dir, ['merge-base', 'HEAD', MAIN]);
  const rebased = git(dir, ['rebase', MAIN]);

  if (!rebased.ok) {
    const conflicts = lines(git(dir, ['diff', '--name-only', '--diff-filter=U']).out);

    git(dir, ['rebase', '--abort']);

    refuse(
      conflicts.length > 0
        ? `git rebase ${MAIN} conflicts in ${conflicts.join(', ')}; aborted, nothing changed`
        : `git rebase ${MAIN} failed; aborted, nothing changed:\n${rebased.err}`,
    );
  }

  const ahead = Number(gitOut(dir, ['rev-list', '--count', `${MAIN}..HEAD`]));

  if (ahead === 0) refuse(`${branch} has no commits ahead of ${MAIN}`);

  const message =
    ahead > 1 &&
    squashMessage(
      gitOut(dir, ['log', '--reverse', '-z', '--format=%B', `${MAIN}..HEAD`])
        .split('\0')
        .filter((text) => text.trim()),
    );

  const landed = message || (ahead === 1 && gitOut(dir, ['log', '-1', '--format=%B']));
  const problem = landed && checkCommitMessage(landed);

  if (problem) refuse(`the ${message ? 'squash' : 'commit'} message: ${problem}`);

  const files = lines(gitOut(dir, ['diff', '--name-only', `${MAIN}...HEAD`]));
  const tier = tierOf(found.plan == null ? null : parseTouches(found.plan));
  const id = patchId(dir);

  if (tier === 'full') {
    if (!hasTesterRow(readLedger(main), { ticket: key, patchId: id, worker: LAND })) {
      refuse(`full tier: no tester row in ${LEDGER} for patch-id ${id}`);
    }
  }

  const gates = gatesOf({ repo, dir, files });

  const log = openLog(main, key);

  const installed = installAfterRebase({
    files: lines(gitOut(dir, ['diff', '--name-only', base, MAIN])),
    install: () =>
      step(log, 'pnpm install --frozen-lockfile', 'pnpm', ['install', '--frozen-lockfile'], dir),
  });

  if (!installed.ok) {
    console.log(tail(installed.output).join('\n'));
    refuse(`pnpm install after the rebase failed in ${dir}; ${MAIN} untouched`);
  }

  if (!REPOS[repo].gates && docsOnly(files)) {
    console.log('docs only: test:unit and test:ui skipped');
  }

  const down = await downServices(gates);

  if (down.length > 0) {
    const names = down.map(({ name }) => name).join(', ');

    refuse(`${names} not reachable; ${MAIN} untouched; start with: ${dockerUp(down)}`);
  }

  for (const gate of gates) {
    let result = step(log, `pnpm ${gate}`, 'pnpm', gate.split(' '), dir);
    const retry = !result.ok && gate === 'test:browser' && flakyRetry(result.output);

    if (retry) {
      const known = retry.tests.map(({ test, finding }) => `${test} (${finding})`).join(', ');

      result = step(log, `pnpm ${gate} retry`, 'pnpm', [gate, ...retry.args], dir);

      if (result.ok) {
        appendLedger(main, {
          ticket: key,
          patchId: id,
          level: 'flaky',
          evidence: `pnpm ${gate}: ${known} failed, then passed on retry`,
          verifier: LAND,
        });
      }
    }

    if (!result.ok) {
      appendLedger(main, {
        ticket: key,
        patchId: id,
        level: 'failed',
        evidence: `pnpm ${gate}`,
        verifier: LAND,
      });

      console.log(tail(result.output).join('\n'));
      refuse(`pnpm ${gate} is red; ${MAIN} untouched; full log: ${path.relative(main, log)}`);
    }
  }

  if (message) {
    const tip = gitOut(dir, ['rev-parse', 'HEAD']);
    const file = path.join(os.tmpdir(), `frogbot-land-${key}.msg`);

    writeFileSync(file, message);
    gitOut(dir, ['reset', '--soft', MAIN]);

    const committed = step(
      log,
      'git commit',
      'git',
      ['commit', '--quiet', '--cleanup=whitespace', '-F', file],
      dir,
    );

    rmSync(file, { force: true });

    if (!committed.ok) {
      git(dir, ['reset', '--soft', tip]);
      console.log(tail(committed.output).join('\n'));
      refuse(`the squash commit failed; ${branch} is back at ${tip.slice(0, 8)}`);
    }
  }

  return { gates, landed: patchId(dir), log };
}

async function commandLand(main, { ticket, part }) {
  const found = findTicket(main, ticket);
  const repo = repoOf(found);
  const checkout = checkoutOf(main, repo);
  const key = ticketKeyOf({ ticket, part });
  const tree = worktrees(checkout).find((candidate) => keyOfWorktree(candidate) === key);

  if (!tree) refuse(`no worktree for ticket ${key}; run pnpm ticket new ${key}`);

  const { path: dir, branch } = tree;

  if (!branch) refuse(`${dir} has no branch checked out`);

  const current = git(checkout, ['symbolic-ref', '--short', 'HEAD']).out;

  if (current !== MAIN) {
    refuse(`the main checkout ${checkout} is on "${current || 'a detached HEAD'}", not ${MAIN}`);
  }

  const dirty = gitOut(dir, ['status', '--porcelain', '--untracked-files=all']);

  if (dirty) refuse(`${dir} has uncommitted changes:\n${dirty}`);

  const release = await acquireSlot(`land ${key}`, LAND_LOCK);

  try {
    await landSerialized({ main, checkout, repo, found, key, dir, branch });
  } finally {
    release();
  }
}

async function landSerialized({ main, checkout, repo, found, key, dir, branch }) {
  const { gates, landed, log } = await untilMainSettles({
    head: () => gitOut(checkout, ['rev-parse', MAIN]),
    round: () => landRound({ main, repo, found, key, dir, branch }),
  });

  const before = gitOut(checkout, ['rev-parse', MAIN]);
  const merged = git(checkout, ['merge', '--ff-only', '--quiet', branch]);

  if (!merged.ok) refuse(`git merge --ff-only refused; ${MAIN} untouched:\n${merged.err}`);

  appendLedger(main, {
    ticket: key,
    patchId: landed,
    level: landLevel(gates),
    evidence: gates.map((gate) => `pnpm ${gate}`).join(', '),
    verifier: LAND,
  });

  installAfterLand({
    files: lines(gitOut(checkout, ['diff', '--name-only', before, MAIN])),
    checkout,
    install: () =>
      step(
        log,
        'pnpm install --frozen-lockfile',
        'pnpm',
        ['install', '--frozen-lockfile'],
        checkout,
      ),
  });

  const inRepo = checkout === main ? 'git' : `git -C ${checkout}`;

  console.log(`${MAIN} ${gitOut(checkout, ['log', '-1', '--format=%h %s', MAIN])}`);
  console.log(`${inRepo} worktree remove ${dir} && ${inRepo} branch -d ${branch}`);
}

async function ensureServices({ root, gates }) {
  const down = await downServices(gates);

  if (down.length === 0) return;

  const profiles = [...new Set(down.map(({ profile }) => profile))];

  if (process.env.CLAUDE_CODE_REMOTE === 'true') {
    console.log(`starting ${profiles.join(', ')}`);

    const started = spawnSync('bash', ['scripts/cloud-services.sh', ...profiles], {
      cwd: root,
      stdio: 'inherit',
    });

    if (started.status === 0) return;
  }

  refuse(
    `${down.map(({ name }) => name).join(', ')} not reachable; nothing ran; start with: ${dockerUp(down)}`,
  );
}

async function affectedGroups(root, log) {
  const inputs = await verifyInputs(root, log);

  if (!inputs.built.ok) {
    return {
      failed: {
        group: 'build',
        command: 'build stale packages',
        output: inputs.built.groups.flat().join('\n'),
      },
    };
  }

  const set = affectedSet({ ...inputs, remote: process.env.CLAUDE_CODE_REMOTE === 'true' });

  return {
    failed: null,
    groups: verifyGroups(set),
    uncovered: set.uncovered.filter((file) => existsSync(path.join(root, file))),
    deferred: set.browserDeferred,
  };
}

function recordFailure(main, { key, patchId, failed }) {
  appendLedger(main, {
    ticket: key,
    patchId,
    level: 'failed',
    evidence: `${failed.command} failed`,
    verifier: VERIFY,
  });
}

function refuseRed(main, { failed, log }) {
  console.log(tail(failed.output).join('\n'));
  refuse(`${failed.group} is red; full log: ${path.relative(main, log)}`);
}

async function commandVerify(main, { list }) {
  const root = gitOut(process.cwd(), ['rev-parse', '--show-toplevel']);
  const branch = git(root, ['symbolic-ref', '--short', 'HEAD']).out || null;
  const home = path.dirname(
    gitOut(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']),
  );

  const remote = process.env.CLAUDE_CODE_REMOTE === 'true';
  const branchKey = verifyKey({ root, home, branch, remote });

  if (!branchKey) {
    refuse(
      remote
        ? `${branch ?? 'HEAD'} is not a ticket branch; verify on claude/ticket-<n>-<slug>`
        : `${root} is not a ticket worktree; run verify in <repo>-ticket<n>`,
    );
  }

  const keyed = ISSUE_KEY.test(branchKey);
  const checkoutRepo = remote || keyed ? repoAt(main, home) : null;

  if (checkoutRepo === null && (remote || keyed)) {
    refuse(`${home} is not a frogbot, sidekick or platform checkout`);
  }

  const found = findTicket(
    main,
    keyed ? branchKey : Number(TICKET_KEY.exec(branchKey)[1]),
    checkoutRepo,
  );

  const repo = checkoutRepo ?? repoOf(found);
  const key = checkoutRepo ? String(found.ticket) : branchKey;

  if (repoAt(main, home) !== repo) {
    refuse(`ticket ${key} is a ${repo} ticket; run verify in ${worktreePath(main, key, repo)}`);
  }

  const tier = tierOf(found.plan == null ? null : parseTouches(found.plan));
  const log = openLog(main, `${key}-verify`);
  const {
    groups,
    uncovered,
    failed,
    deferred = [],
  } = REPOS[repo].gates
    ? {
        groups: repoGroups(repoGates(REPOS[repo].gates, packageScripts(root))),
        uncovered: [],
        failed: null,
      }
    : await affectedGroups(root, log);

  const deferredNote =
    deferred.length > 0
      ? `browser projects left to CI (add the \`browser\` label to the PR): ${deferred.join(', ')}`
      : null;

  if (failed) {
    if (!list) recordFailure(main, { key, patchId: worktreePatchId(root), failed });

    refuseRed(main, { failed, log });
  }

  if (list) {
    console.log(formatList({ tier, groups, uncovered }).join('\n'));
    if (deferredNote) console.log(deferredNote);

    return;
  }

  console.log(`tier: ${tier}`);
  if (deferredNote) console.log(deferredNote);

  if (groups.length === 0) refuse('no check or test covers this diff; nothing ran, no ledger row');

  await ensureServices({
    root,
    gates: groups
      .flatMap(({ commands }) => commands.map((command) => command[1]))
      .filter((gate) => gate === 'test:int:mongo' || gate === 'test:int:pg'),
  });

  const id = worktreePatchId(root);
  const result = await runGroups({ root, log, groups });

  console.log(formatUncovered(uncovered).join('\n'));

  if (!result.ok) {
    recordFailure(main, { key, patchId: id, failed: result.failed });
    refuseRed(main, { failed: result.failed, log });
  }

  const level = levelReached(result.passed);

  appendLedger(main, {
    ticket: key,
    patchId: id,
    level,
    evidence: result.passed.map((group) => `${group.group} ${groupSize(group)}`).join('; '),
    verifier: VERIFY,
  });

  console.log(
    `ledger: ${level} for patch-id ${id.slice(0, 12)} · full log: ${path.relative(main, log)}`,
  );
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.error) {
    console.error(`ticket: ${options.error}. ${USAGE}`);
    process.exit(2);
  }

  try {
    const root = mainCheckout();
    const commands = {
      new: commandNew,
      land: commandLand,
      status: commandStatus,
      stats: commandStats,
      found: commandFound,
      decisions: commandDecisions,
      verify: commandVerify,
    };

    await commands[options.command](root, options);
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;

    console.error(`ticket ${options.command}: ${error.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
