import { rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { SourceCollection } from '../../../../packages/plugins/plugin-dojo/src/cli/files.js';
import {
  databaseFile,
  sourceFiles,
} from '../../../../packages/plugins/plugin-dojo/src/cli/files.js';
import { git, gitRepo, tempDir, writeFiles } from './helpers.js';

const collections: SourceCollection[] = [
  { slug: 'posts' },
  { slug: 'files', upload: { staticDir: 'files' } },
  { slug: 'images', upload: { staticDir: 'media' } },
  { slug: 'avatars', upload: {} },
  { slug: 'remote', upload: { staticDir: 'src', disableLocalStorage: true } },
];

const databaseUrl = 'file:./data/my.db';

const shipped = {
  'package.json': '{"name":"deals"}',
  'pnpm-lock.yaml': '',
  'src/frogbot.config.ts': 'export default {};',
  'src/page.tsx': 'old',
  'data/seed.json': '[]',
};

const neverShipped = {
  '.env.example': 'STRIPE_KEY=',
  '.env.production': 'STRIPE_KEY=sk_live',
  '.frogbot/app.json': '{"appId":"1"}',
  'frogbot.db': '',
  'frogbot.db-wal': '',
  'x.sqlite': '',
  'data/my.db': '',
  'data/my.db-journal': '',
  'files/a.png': '',
  'media/b.png': '',
  'avatars/c.png': '',
  'node_modules/x/index.js': '',
  '.next/y': '',
  'packages/ui/node_modules/z.js': '',
};

describe('sourceFiles', () => {
  it('ships the working files of a git repo, not the last commit', async () => {
    const root = await tempDir();

    await gitRepo(root);
    await writeFiles(root, { ...shipped, ...neverShipped, 'src/gone.ts': '' });
    await git(root, 'add', '-f', '.');
    await git(root, 'commit', '-qm', 'init');

    await writeFile(join(root, 'src/page.tsx'), 'new');
    await writeFiles(root, { 'src/new.tsx': '' });
    await rm(join(root, 'src/gone.ts'));

    const { files } = await sourceFiles({ root, collections, databaseUrl });

    expect(files.sort()).toEqual([...Object.keys(shipped), 'src/new.tsx'].sort());
  });

  it('leaves out files git ignores, and names the symlinks it leaves out', async () => {
    const root = await tempDir();

    await gitRepo(root);
    await writeFiles(root, { ...shipped, '.gitignore': 'dist\n', 'dist/out.js': '' });
    await symlink(join(root, 'package.json'), join(root, 'link.json'));
    await symlink(join(root, 'src'), join(root, 'source'));

    const { files, symlinks } = await sourceFiles({ root, collections, databaseUrl });

    expect(files.sort()).toEqual([...Object.keys(shipped), '.gitignore'].sort());
    expect(symlinks.sort()).toEqual(['link.json', 'source']);
  });

  it('leaves out a tracked file reached through a folder later swapped for a symlink', async () => {
    const root = await tempDir();
    const outside = await tempDir();

    await gitRepo(root);
    await writeFiles(root, { ...shipped, 'cfg/a.txt': 'tracked' });
    await git(root, 'add', '-A');
    await writeFiles(outside, { 'a.txt': 'secret' });
    await rm(join(root, 'cfg'), { recursive: true });
    await symlink(outside, join(root, 'cfg'));

    const { files, symlinks } = await sourceFiles({ root, collections, databaseUrl });

    expect(files.sort()).toEqual(Object.keys(shipped).sort());
    expect(symlinks.sort()).toEqual(['cfg', 'cfg/a.txt']);
  });

  it('never ships the login file, even inside the app', async () => {
    const root = await tempDir();

    await gitRepo(root);
    await writeFiles(root, { ...shipped, 'config/frogbotai/auth.json': '{"tokens":{}}' });

    const { files } = await sourceFiles({
      root,
      collections,
      databaseUrl,
      authFile: join(root, 'config/frogbotai/auth.json'),
    });

    expect(files.sort()).toEqual(Object.keys(shipped).sort());
  });

  it('keeps .env files out in every spelling and place, even un-ignored', async () => {
    for (const useGit of [true, false]) {
      const root = await tempDir();

      await writeFiles(root, {
        ...shipped,
        '.gitignore': '!.env\n!.env.local\n',
        '.env/secret.txt': 's',
        'apps/web/.env.local': 's',
        '.ENV.local': 's',
        '.Env.Production': 's',
        '.env ': 's',
        'src/.envrc': 's',
      });

      if (useGit) {
        await gitRepo(root);
        await git(root, 'add', '-Af');
      }

      const { files } = await sourceFiles({ root, collections, databaseUrl });

      expect(files.sort()).toEqual([...Object.keys(shipped), '.gitignore'].sort());
    }
  });

  it('names the symlinks it leaves out without git', async () => {
    const root = await tempDir();

    await writeFiles(root, shipped);
    await symlink(join(root, 'package.json'), join(root, 'link.json'));

    const { files, symlinks } = await sourceFiles({ root, collections, databaseUrl });

    expect(files.sort()).toEqual(Object.keys(shipped).sort());
    expect(symlinks).toEqual(['link.json']);
  });

  it('ships a path starting with @, and a file named ...', async () => {
    const root = await tempDir();

    await gitRepo(root);
    await writeFiles(root, { ...shipped, '@types/env.d.ts': '', '@notes': '', '...': '' });

    const { files } = await sourceFiles({ root, collections, databaseUrl });

    expect(files.sort()).toEqual(
      [...Object.keys(shipped), '@types/env.d.ts', '@notes', '...'].sort(),
    );
  });

  it('lists only the app folder inside a larger repo', async () => {
    const repo = await tempDir();
    const root = join(repo, 'apps/deals');

    await gitRepo(repo);
    await writeFiles(repo, { 'README.md': '' });
    await writeFiles(root, shipped);

    const { files } = await sourceFiles({ root, collections, databaseUrl });

    expect(files.sort()).toEqual(Object.keys(shipped).sort());
  });

  it('honours nested .gitignore files without git', async () => {
    const root = await tempDir();

    await writeFiles(root, {
      ...shipped,
      ...neverShipped,
      '.gitignore': 'dist\n*.log\n',
      'dist/out.js': '',
      'debug.log': '',
      'src/.gitignore': 'generated/\n!keep.log\n',
      'src/generated/a.ts': '',
      'src/keep.log': '',
      'generated/b.ts': '',
    });

    const { files } = await sourceFiles({ root, collections, databaseUrl });

    expect(files.sort()).toEqual(
      [
        ...Object.keys(shipped),
        '.gitignore',
        'src/.gitignore',
        'src/keep.log',
        'generated/b.ts',
      ].sort(),
    );
  });

  it('leaves out a database whose URL has encoded characters', async () => {
    const root = await tempDir();

    await writeFiles(root, { ...shipped, 'data/my db.db': '', 'data/my db.db-wal': '' });

    const { files } = await sourceFiles({
      root,
      collections: [],
      databaseUrl: 'file:./data/my%20db.db',
    });

    expect(files.sort()).toEqual(Object.keys(shipped).sort());
  });

  it('accepts a file:// database URL and ignores a database outside the app', async () => {
    const root = await tempDir();

    await writeFiles(root, { ...shipped, 'db/app.db': '' });

    const inApp = await sourceFiles({
      root,
      collections: [],
      databaseUrl: `file://${join(root, 'db/app.db')}`,
    });

    const outside = await sourceFiles({
      root,
      collections: [],
      databaseUrl: 'file:../elsewhere.db',
    });

    expect(inApp.files).not.toContain('db/app.db');
    expect(outside.files.sort()).toEqual([...Object.keys(shipped), 'db/app.db'].sort());
  });
});

describe('databaseFile', () => {
  it('reads the database path from a file: URL', () => {
    expect(databaseFile('file:/data/frogbot.db', '/app')).toBe('/data/frogbot.db');
    expect(databaseFile('file:./frogbot.db?mode=rw', '/app')).toBe('/app/frogbot.db');
    expect(databaseFile('postgres://x', '/app')).toBeUndefined();
    expect(databaseFile('file::memory:', '/app')).toBeUndefined();
  });

  it('decodes the path once, and keeps a path it cannot decode as written', () => {
    expect(databaseFile('file:./my%20db.db', '/app')).toBe('/app/my db.db');
    expect(databaseFile('file:///data/my%2520db.db', '/app')).toBe('/data/my%20db.db');
    expect(databaseFile('file:./100%.db', '/app')).toBe('/app/100%.db');
    expect(databaseFile('file:///data/100%.db', '/app')).toBe('/data/100%.db');
  });
});
