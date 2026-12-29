import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import prettier from 'prettier';
import { afterEach, describe, expect, it } from 'vitest';

import { detectPackageManager, scaffold } from '../../../packages/create-frogbot-app/src/index.js';
import type { TemplateRegistryEntry } from '../../../packages/create-frogbot-app/src/templates.js';
import { getTemplate, TEMPLATES } from '../../../packages/create-frogbot-app/src/templates.js';

const packageRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../packages/create-frogbot-app',
);

const templateDir = packedDir(getTemplate('blank'));
const roots: string[] = [];

function packedDir(template: TemplateRegistryEntry) {
  return path.join(packageRoot, 'dist', 'templates', template.name);
}

function createDest(template = getTemplate('blank'), projectName = 'test-app') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'create-frogbot-app-'));
  roots.push(root);

  return { dest: path.join(root, projectName), projectName, template };
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

describe('scaffold', () => {
  it('creates the packed blank template with formatting and the canonical src layout', () => {
    const options = createDest(undefined, 'frog.test-app');

    scaffold({ ...options, ai: 'openai', templateDir });

    const pkg = JSON.parse(fs.readFileSync(path.join(options.dest, 'package.json'), 'utf8')) as {
      devDependencies?: Record<string, string>;
      name: string;
      private?: boolean;
      scripts?: Record<string, string>;
    };

    expect(pkg).toMatchObject({ name: 'frog.test-app' });
    expect(pkg.private).toBeUndefined();
    expect(pkg.scripts).toMatchObject({
      format: 'prettier --write .',
      'format:check': 'prettier --check .',
    });
    expect(pkg.devDependencies?.prettier).toBe('^3.2.5');
    expect(fs.existsSync(path.join(options.dest, '.gitignore'))).toBe(true);
    expect(fs.existsSync(path.join(options.dest, '.prettierrc.json'))).toBe(true);
    expect(fs.existsSync(path.join(options.dest, 'gitignore'))).toBe(false);
    expect(fs.existsSync(path.join(options.dest, 'src', 'agents', 'assistant.ts'))).toBe(true);
    expect(fs.existsSync(path.join(options.dest, 'src', 'app'))).toBe(true);
    expect(fs.readdirSync(path.join(options.dest, 'src', 'collections')).sort()).toEqual([
      'Files.ts',
      'Users.ts',
    ]);
    expect(fs.existsSync(path.join(options.dest, 'src', 'frogbot.config.ts'))).toBe(true);

    const config = fs.readFileSync(path.join(options.dest, 'src', 'frogbot.config.ts'), 'utf8');

    expect(config).toContain("import { todoTools } from 'frogbot/tools'");
    expect(config).toContain('tools: [...todoTools, ...driveTools]');
    expect(fs.existsSync(path.join(options.dest, 'app'))).toBe(false);

    const readme = fs.readFileSync(path.join(options.dest, 'README.md'), 'utf8');

    expect(readme).toContain('Any package manager works');
    expect(readme).toContain('`src/frogbot.config.ts`');
    expect(readme).toContain('To use a root layout instead');
  });

  it('writes a .env with a generated secret alongside the untouched .env.example', () => {
    const options = createDest();
    scaffold({ ...options, templateDir });

    const env = fs.readFileSync(path.join(options.dest, '.env'), 'utf8');
    const secret = /^FROGBOT_SECRET=(.+)$/m.exec(env)?.[1];

    expect(secret).toMatch(/^[0-9a-f]{48}$/);
    expect(env).toContain('DATABASE_URL=file:./frogbot.db');
    expect(fs.readFileSync(path.join(options.dest, '.env.example'), 'utf8')).toContain(
      'FROGBOT_SECRET=YOUR_SECRET_HERE',
    );
  });

  it('writes the provider key to .env only, keeping .env.example secret-free', () => {
    const options = createDest();
    scaffold({ ...options, ai: 'google', apiKey: 'AIza-test', templateDir });

    expect(fs.readFileSync(path.join(options.dest, '.env'), 'utf8')).toContain(
      'GOOGLE_GENERATIVE_AI_API_KEY=AIza-test',
    );

    const example = fs.readFileSync(path.join(options.dest, '.env.example'), 'utf8');

    expect(example).toContain('GOOGLE_GENERATIVE_AI_API_KEY=\n');
    expect(example).not.toContain('AIza-test');
  });

  it('rejects an existing destination without changing it', () => {
    const options = createDest();
    fs.mkdirSync(options.dest);
    const sentinel = path.join(options.dest, 'sentinel');
    fs.writeFileSync(sentinel, 'unchanged');

    expect(() => scaffold({ ...options, templateDir })).toThrow(
      'Directory "test-app" already exists.',
    );
    expect(fs.readFileSync(sentinel, 'utf8')).toBe('unchanged');
  });

  it('surfaces a missing packed template', () => {
    const options = createDest();

    expect(() =>
      scaffold({ ...options, templateDir: path.join(options.dest, 'missing') }),
    ).toThrow();
  });

  it('writes scoped release-age exclusions to the pnpm workspace config for pnpm only', () => {
    const pnpmOptions = createDest();
    scaffold({ ...pnpmOptions, packageManager: 'pnpm', templateDir });

    expect(fs.readFileSync(path.join(pnpmOptions.dest, 'pnpm-workspace.yaml'), 'utf8')).toBe(
      "packages:\n  - '.'\nallowBuilds:\n  sharp: true\n  esbuild: true\nminimumReleaseAgeExclude:\n  - frogbot\n  - '@frogbotai/*'\n",
    );

    const pkg = JSON.parse(
      fs.readFileSync(path.join(pnpmOptions.dest, 'package.json'), 'utf8'),
    ) as {
      pnpm?: unknown;
    };

    expect(pkg.pnpm).toBeUndefined();

    for (const packageManager of ['bun', 'npm', 'yarn'] as const) {
      const options = createDest();
      scaffold({ ...options, packageManager, templateDir });

      expect(fs.existsSync(path.join(options.dest, 'pnpm-workspace.yaml'))).toBe(false);
    }
  });

  it('detects the package manager that invoked the scaffolder', () => {
    expect(detectPackageManager('pnpm/10.26.0 npm/? node/v24.22.0')).toBe('pnpm');
    expect(detectPackageManager('yarn/4.6.0 npm/? node/v24.22.0')).toBe('yarn');
    expect(detectPackageManager('bun/1.3.13 npm/? node/v24.22.0')).toBe('bun');
    expect(detectPackageManager('npm/10.9.0 node/v24.22.0')).toBe('npm');
    expect(detectPackageManager('')).toBe('npm');
  });
});

describe.each(TEMPLATES)('packed $name template', (template) => {
  it('does not expose Payload branding in generated source files', () => {
    const options = createDest(template);
    scaffold({ ...options, templateDir: packedDir(template) });

    const files = fs.readdirSync(options.dest, { recursive: true, withFileTypes: true });

    for (const file of files) {
      if (!file.isFile()) continue;
      const content = fs.readFileSync(path.join(file.parentPath, file.name), 'utf8');

      expect(content).not.toContain('@payloadcms/');
    }
  });

  it('packs only versions a generated app can install outside the workspace', () => {
    const databaseDependencies = JSON.parse(
      fs.readFileSync(path.join(packageRoot, 'dist', 'database-dependencies.json'), 'utf8'),
    ) as Record<string, Record<string, string>>;

    const pkg = JSON.parse(
      fs.readFileSync(path.join(packedDir(template), 'package.json'), 'utf8'),
    ) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };

    const versions = [
      ...Object.values(databaseDependencies).flatMap(Object.values),
      ...Object.values(pkg.dependencies),
      ...Object.values(pkg.devDependencies),
    ];

    expect(Object.keys(databaseDependencies).sort()).toEqual(['mongodb', 'postgres', 'sqlite']);
    expect(versions.filter((version) => /^(catalog|workspace):/.test(version))).toEqual([]);
  });

  it.runIf(!template.ai)('scaffolds no AI provider by default, never the Zen free tier', () => {
    const options = createDest(template);

    scaffold({ ...options, templateDir: packedDir(template) });

    const config = fs.readFileSync(path.join(options.dest, 'src', 'frogbot.config.ts'), 'utf8');
    const env = fs.readFileSync(path.join(options.dest, '.env'), 'utf8');
    const example = fs.readFileSync(path.join(options.dest, '.env.example'), 'utf8');

    expect(config).not.toContain('ai:');
    expect(config).not.toContain('agents:');
    expect(config).not.toContain('tools:');
    expect(config).not.toContain("apiKey: 'public'");
    expect(fs.existsSync(path.join(options.dest, 'src', 'agents'))).toBe(false);
    expect(env).not.toContain('OPENAI_API_KEY');
    expect(env).not.toContain('OPENCODE_API_KEY');
    expect(example).not.toContain('OPENAI_API_KEY');
    expect(example).not.toContain('OPENCODE_API_KEY');
  });

  it.runIf(template.ai)('scaffolds its default provider when it needs AI', () => {
    const options = createDest(template);

    scaffold({ ...options, database: template.defaultDatabase, templateDir: packedDir(template) });

    const config = fs.readFileSync(path.join(options.dest, 'src', 'frogbot.config.ts'), 'utf8');
    const example = fs.readFileSync(path.join(options.dest, '.env.example'), 'utf8');

    expect(config).toContain(`defaultModel: '${template.ai!.defaultModels[template.ai!.default]}'`);
    expect(example).toContain('AWS_BEARER_TOKEN_BEDROCK=');
    expect(example).not.toContain('OPENCODE_API_KEY');
  });
});

describe('first run of the packed blank template', () => {
  function readme(dest: string) {
    return fs.readFileSync(path.join(dest, 'README.md'), 'utf8');
  }

  it('writes the README for --ai none without agents, chats or markers', () => {
    const options = createDest();

    scaffold({ ...options, ai: 'none', packageManager: 'npm', templateDir });

    const text = readme(options.dest);

    expect(text).not.toMatch(/agent `access`|two agents|\*\*Chats\*\*|OPENAI_API_KEY/);
    expect(text).toContain('created with `--ai none`');
    expect(text).toContain('`npx frogbot up`');
    expect(text).not.toContain('<!--');
  });

  it('writes the README for an AI provider without the --ai none sections', () => {
    const options = createDest();

    scaffold({ ...options, ai: 'openai', templateDir });

    const text = readme(options.dest);

    expect(text).toContain('two agents (`general` and `assistant`)');
    expect(text).toContain('**Chats**');
    expect(text).not.toContain('--ai none');
    expect(text).not.toContain('<!--');
  });

  it.each([
    ['npm', 'npm run dev', 'npx frogbot up'],
    ['pnpm', 'pnpm dev', 'pnpm frogbot up'],
    ['yarn', 'yarn dev', 'yarn frogbot up'],
    ['bun', 'bun run dev', 'bunx frogbot up'],
  ] as const)('writes %s commands in READMEs Prettier accepts', async (packageManager, dev, up) => {
    for (const [template, ai] of TEMPLATES.flatMap((entry) =>
      (['none', 'openai'] as const)
        .filter((provider) => provider !== 'none' || !entry.ai)
        .map((provider) => [entry, provider] as const),
    )) {
      const options = createDest(template);

      scaffold({ ...options, ai, packageManager, templateDir: packedDir(template) });

      const text = readme(options.dest);
      const filepath = path.join(options.dest, 'README.md');

      expect(text).toContain(dev);

      if (template.name === 'blank') expect(text).toContain(up);

      expect(
        await prettier.check(text, { ...(await prettier.resolveConfig(filepath)), filepath }),
      ).toBe(true);

      if (packageManager !== 'npm') expect(text).not.toMatch(/npm run |npx /);
    }
  });

  it('pre-approves install scripts for npm as pnpm-workspace.yaml does for pnpm', () => {
    for (const packageManager of ['npm', 'pnpm'] as const) {
      const options = createDest();

      scaffold({ ...options, packageManager, templateDir });

      const pkg = JSON.parse(fs.readFileSync(path.join(options.dest, 'package.json'), 'utf8')) as {
        allowScripts?: Record<string, boolean>;
      };

      expect(pkg.allowScripts).toEqual({ esbuild: true, sharp: true });
    }
  });

  it.each(TEMPLATES)('keeps the bundled skills out of Prettier in $name', (template) => {
    const options = createDest(template);

    scaffold({ ...options, templateDir: packedDir(template) });

    const ignored = fs.readFileSync(path.join(options.dest, '.prettierignore'), 'utf8').split('\n');

    expect(ignored).toEqual(expect.arrayContaining(['.claude/', '.agents/']));
  });

  it('adds no Payload package to a generated app', () => {
    const databaseDependencies = JSON.parse(
      fs.readFileSync(path.join(packageRoot, 'dist', 'database-dependencies.json'), 'utf8'),
    ) as Record<string, Record<string, string>>;

    const names = Object.values(databaseDependencies).flatMap(Object.keys);

    expect(names.filter((name) => name === 'payload' || name.startsWith('@payloadcms/'))).toEqual(
      [],
    );
  });
});
