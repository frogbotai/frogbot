import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { env, type Environment } from '@frogbotai/plugin-environments';

const sample = join(process.cwd(), 'sample-app');

const tools =
  'apt-get update -qq && apt-get install -y -qq git ripgrep ca-certificates >/dev/null';

const files = readdirSync(sample, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name));

const writeFiles = files.map((file) => {
  const path = file.slice(sample.length + 1);
  const body = readFileSync(file).toString('base64');

  return `mkdir -p "$(dirname '${path}')" && echo ${body} | base64 -d > '${path}'`;
});

/** A tiny VM with a sample todo app in it, so the demo needs no repo and no token. */
export const playground: Environment = {
  name: 'playground',
  image: 'node:22-slim',
  size: { cpus: 1, memoryMb: 1024, diskGb: 10 },
  workdir: '/workspace',
  scripts: {
    setup: [
      'set -e',
      tools,
      ...writeFiles,
      'git config --global user.name "Demo agent"',
      'git config --global user.email "agent@example.com"',
      'git init -q -b main',
      'git add -A',
      'git commit -qm "Todo app"',
      'git clone -q --bare . /srv/origin.git',
      'git remote add origin /srv/origin.git',
      'git push -q -u origin main',
    ].join('\n'),
  },
};

/** Your own repo, when `GITHUB_REPO` is set. smolvm swaps the token in outside the VM. */
export const github: Environment | undefined = process.env.GITHUB_REPO
  ? {
      name: 'github',
      image: 'node:22',
      size: { cpus: 2, memoryMb: 2048, diskGb: 10 },
      repo: { url: process.env.GITHUB_REPO },
      credentials: {
        GITHUB_TOKEN: {
          from: env('GITHUB_TOKEN'),
          hosts: ['github.com', 'api.github.com'],
        },
      },
      scripts: {
        setup: `${tools}\nif [ -f package-lock.json ]; then npm ci; elif [ -f package.json ]; then npm install; fi`,
      },
    }
  : undefined;
