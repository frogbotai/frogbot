import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { applyTemplate } from '../../../packages/create-frogbot-app/src/index.js';
import { missingKeyWarning } from '../../../packages/create-frogbot-app/src/lib/ai.js';
import { getTemplate } from '../../../packages/create-frogbot-app/src/templates.js';

const blank = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../templates/blank',
);

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function scaffoldNone(config: string, dependencies: Record<string, string>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'create-frogbot-app-ai-'));
  const dest = path.join(root, 'app');

  roots.push(root);

  fs.cpSync(blank, dest, {
    recursive: true,
    filter: (source) => !['.next', 'node_modules'].includes(path.basename(source)),
  });

  fs.writeFileSync(path.join(dest, 'src', 'frogbot.config.ts'), config);

  const pkgPath = path.join(dest, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
    dependencies: Record<string, string>;
  };

  fs.writeFileSync(
    pkgPath,
    JSON.stringify({ ...pkg, dependencies: { ...pkg.dependencies, ...dependencies } }),
  );

  applyTemplate(dest, {
    ai: 'none',
    database: 'sqlite',
    databaseDependencies: { sqlite: {}, postgres: {}, mongodb: {} },
    projectName: 'my-app',
    template: getTemplate('blank'),
    version: '0.39.0',
  });

  return {
    config: fs.readFileSync(path.join(dest, 'src', 'frogbot.config.ts'), 'utf8'),
    dependencies: (JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as typeof pkg).dependencies,
  };
}

describe('--ai none', () => {
  it('drops memory and deep research with their imports and packages, and keeps MCP', () => {
    const { config, dependencies } = scaffoldNone(
      `import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { createBraveSearch } from '@frogbotai/piece-brave-search';
import { apiKeysPlugin } from '@frogbotai/plugin-api-keys';
import { deepResearchPlugin } from '@frogbotai/plugin-deep-research';
import { mcpPlugin } from '@frogbotai/plugin-mcp';
import { buildConfig } from 'frogbot';
import { databaseMemory } from 'frogbot/memory';

export default buildConfig({
  secret: process.env.FROGBOT_SECRET || '',
  db: sqliteAdapter({ client: { url: '' } }),
  collections: [],
  ai: { defaultModel: 'openai/gpt-5.4-mini', providers: { openai: true } },
  memory: databaseMemory({ access: { read: ({ req }) => Boolean(req.user) } }),
  plugins: [
    apiKeysPlugin(),
    mcpPlugin(),
    deepResearchPlugin({
      search: createBraveSearch(
        process.env.BRAVE_API_KEY ? { auth: { apiKey: process.env.BRAVE_API_KEY } } : undefined,
      ).searchWeb,
      agents: process.env.BRAVE_API_KEY ? undefined : [],
    }),
  ],
});
`,
      {
        '@frogbotai/piece-brave-search': '0.39.0',
        '@frogbotai/plugin-api-keys': '0.39.0',
        '@frogbotai/plugin-deep-research': '0.39.0',
        '@frogbotai/plugin-mcp': '0.39.0',
      },
    );

    expect(config).not.toMatch(/memory|Memory|deepResearch|BraveSearch|BRAVE_API_KEY|ai:/);
    expect(config).toMatch(/plugins: \[\s*apiKeysPlugin\(\),\s*mcpPlugin\(\)\s*\]/);
    expect(config).toContain("import { mcpPlugin } from '@frogbotai/plugin-mcp';");
    expect(dependencies).not.toHaveProperty('@frogbotai/plugin-deep-research');
    expect(dependencies).not.toHaveProperty('@frogbotai/piece-brave-search');
    expect(dependencies).toHaveProperty('@frogbotai/plugin-mcp');
    expect(dependencies).toHaveProperty('@frogbotai/plugin-api-keys');
  });
});

describe('missingKeyWarning', () => {
  it.each([
    ['openai', 'OPENAI_API_KEY'],
    ['anthropic', 'ANTHROPIC_API_KEY'],
    ['google', 'GOOGLE_GENERATIVE_AI_API_KEY'],
  ] as const)('asks for %s before chatting', (ai, keyEnv) => {
    const warning = missingKeyWarning({ ai, projectName: 'my-app' }, {});

    expect(warning).toBe(`Set ${keyEnv} in my-app/.env before chatting.`);
  });

  it('asks for a Bedrock key or AWS_PROFILE before chatting', () => {
    const warning = missingKeyWarning({ ai: 'bedrock', projectName: 'my-app' }, {});

    expect(warning).toBe(
      'Set AWS_BEARER_TOKEN_BEDROCK (or AWS_PROFILE) in my-app/.env before chatting.',
    );
  });

  it('asks for a Zen key before chatting', () => {
    const warning = missingKeyWarning({ ai: 'zen', projectName: 'my-app' }, {});

    expect(warning).toBe('Set OPENCODE_API_KEY in my-app/.env before chatting.');
  });

  it.each([
    ['openai', 'OPENAI_API_KEY'],
    ['bedrock', 'AWS_BEARER_TOKEN_BEDROCK'],
  ] as const)('says a %s key found in the environment was not copied to .env', (ai, keyEnv) => {
    const warning = missingKeyWarning({ ai, projectName: 'my-app' }, { [keyEnv]: 'sk-env' });

    expect(warning).toBe(
      `Found ${keyEnv} in your environment but did not copy it to my-app/.env. Add it there, or scaffold with --api-key.`,
    );
  });

  it('stays silent when a key was given or no provider was chosen', () => {
    expect(missingKeyWarning({ ai: 'openai', apiKey: 'sk-test', projectName: 'my-app' }, {})).toBe(
      undefined,
    );
    expect(missingKeyWarning({ ai: 'none', projectName: 'my-app' }, {})).toBe(undefined);
  });
});
