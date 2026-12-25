import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

import { writeOverrides } from './lib/overrides.mjs';
import { declarationProblems, storeProblems, uiManifestProblems } from './lib/uiPackage.mjs';

const repoRoot = process.cwd();
const packageRoot = path.join(repoRoot, 'packages/ui');
const protocolRoot = path.join(repoRoot, 'packages/protocol');
const sdkRoot = path.join(repoRoot, 'packages/sdk');
const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'frogbot-ui-'));
const appRoot = path.join(temporaryRoot, 'app');
const extractedRoot = path.join(temporaryRoot, 'package');
const protocolPackRoot = path.join(temporaryRoot, 'protocol');
const protocolExtractedRoot = path.join(protocolPackRoot, 'package');
const sdkPackRoot = path.join(temporaryRoot, 'sdk');
const installedFields = ['dependencies', 'peerDependencies', 'optionalDependencies'];

const subpaths = [
  '.',
  './icons',
  './icons/*',
  './icons/registry',
  './theme',
  './chat',
  './chat/rest',
  './chat/tools',
  './chat/artifacts',
  './forms',
  './forms/rules',
  './lexical',
  './admin',
  './admin/shared',
  './admin/rsc',
];

const stylesheets = [
  './admin/styles.css',
  './fonts.css',
  './glow.css',
  './styles.css',
  './utilities.css',
];

const nodeEntries = subpaths
  .filter((subpath) => !subpath.startsWith('./admin') && !subpath.includes('*'))
  .concat('./icons/menu');

const run = (command, args, cwd = repoRoot) => {
  execFileSync(command, args, { cwd, stdio: 'inherit' });
};

try {
  run('pnpm', [
    '--filter',
    '@frogbotai/protocol',
    '--filter',
    '@frogbotai/sdk',
    '--filter',
    '@frogbotai/ui',
    'build',
  ]);

  run('pnpm', ['pack', '--pack-destination', temporaryRoot], packageRoot);
  fs.mkdirSync(protocolPackRoot);
  run('pnpm', ['pack', '--pack-destination', protocolPackRoot], protocolRoot);
  fs.mkdirSync(sdkPackRoot);
  run('pnpm', ['pack', '--pack-destination', sdkPackRoot], sdkRoot);

  const tarball = fs.readdirSync(temporaryRoot).find((file) => file.endsWith('.tgz'));
  const protocolTarball = fs.readdirSync(protocolPackRoot).find((file) => file.endsWith('.tgz'));
  assert.ok(tarball);
  const sdkTarball = fs.readdirSync(sdkPackRoot).find((file) => file.endsWith('.tgz'));
  assert.ok(protocolTarball);
  assert.ok(sdkTarball);
  run('tar', ['-xzf', path.join(temporaryRoot, tarball), '-C', temporaryRoot]);
  run('tar', ['-xzf', path.join(protocolPackRoot, protocolTarball), '-C', protocolPackRoot]);

  const packageJSON = JSON.parse(fs.readFileSync(path.join(extractedRoot, 'package.json'), 'utf8'));
  const protocolJSON = JSON.parse(
    fs.readFileSync(path.join(protocolExtractedRoot, 'package.json'), 'utf8'),
  );

  for (const field of installedFields) {
    assert.equal(protocolJSON[field], undefined, `@frogbotai/protocol must not declare ${field}`);
  }

  assert.deepEqual(uiManifestProblems(packageJSON), [], 'the packed @frogbotai/ui manifest');
  assert.equal(packageJSON.dependencies['@frogbotai/protocol'], protocolJSON.version);

  const declarations = fs
    .readdirSync(extractedRoot, { recursive: true })
    .filter((file) => file.endsWith('.d.ts'))
    .map((file) => ({ file, text: fs.readFileSync(path.join(extractedRoot, file), 'utf8') }));

  assert.deepEqual(
    declarationProblems(declarations),
    [],
    'these declarations import frogbot or @frogbotai/sdk',
  );

  assert.deepEqual(Object.keys(packageJSON.exports).sort(), [...subpaths, ...stylesheets].sort());

  for (const subpath of [...subpaths, ...stylesheets]) {
    const entry = packageJSON.exports[subpath];
    assert.equal(typeof entry, 'object');
    if (subpath.includes('*')) continue;
    assert.ok(fs.statSync(path.join(extractedRoot, entry.import)).isFile());
    assert.ok(fs.statSync(path.join(extractedRoot, entry.types)).isFile());
  }

  const cssFiles = fs
    .readdirSync(extractedRoot, { recursive: true })
    .filter((file) => file.endsWith('.css'));

  assert.ok(cssFiles.includes('src/layers.css'));
  assert.ok(cssFiles.includes('src/payload-tokens.css'));
  assert.ok(cssFiles.includes('src/styles.css'));
  assert.ok(cssFiles.includes('src/utilities.css'));
  assert.ok(fs.statSync(path.join(extractedRoot, 'src/styles.css')).size > 0);
  assert.ok(fs.statSync(path.join(extractedRoot, 'src/utilities.css')).size > 0);
  const css = fs.readFileSync(path.join(extractedRoot, 'src/styles.css'), 'utf8');
  assert.ok(css.startsWith('@import "./layers.css";\n'));
  assert.match(css, /@import "\.\/utilities\.css"/);
  assert.match(css, /var\(--color-text\)/);

  const clientFiles = fs
    .readdirSync(path.join(packageRoot, 'src'), { recursive: true })
    .filter((file) => /(?<!\.d)\.tsx?$/.test(file))
    .filter((file) =>
      fs.readFileSync(path.join(packageRoot, 'src', file), 'utf8').startsWith("'use client';"),
    )
    .map((file) => file.replace(/\.tsx?$/, '.js'));

  assert.ok(clientFiles.length > 0);

  assert.deepEqual(
    clientFiles.filter(
      (file) =>
        !fs
          .readFileSync(path.join(extractedRoot, 'dist', file), 'utf8')
          .startsWith("'use client';"),
    ),
    [],
    'these client files lost their "use client" line in the build',
  );

  fs.mkdirSync(path.join(appRoot, 'src'), { recursive: true });
  fs.copyFileSync(path.join(temporaryRoot, tarball), path.join(appRoot, tarball));

  fs.copyFileSync(
    path.join(protocolPackRoot, protocolTarball),
    path.join(appRoot, protocolTarball),
  );

  fs.copyFileSync(path.join(sdkPackRoot, sdkTarball), path.join(appRoot, sdkTarball));

  fs.writeFileSync(
    path.join(appRoot, 'package.json'),
    `${JSON.stringify(
      {
        name: 'frogbot-ui-vite-smoke',
        private: true,
        type: 'module',
        scripts: { build: 'tsc --noEmit && vite build' },
        dependencies: {
          '@frogbotai/protocol': `./${protocolTarball}`,
          '@frogbotai/sdk': `./${sdkTarball}`,
          '@frogbotai/ui': `./${tarball}`,
          '@types/json-schema': '^7.0.15',
          '@types/node': '24.12.3',
          '@types/react': '19.2.14',
          '@types/react-dom': '19.2.3',
          react: '19.3.1',
          'react-dom': '19.3.1',
          typescript: '6.0.3',
          vite: '^6.0.0',
        },
      },
      null,
      2,
    )}\n`,
  );

  fs.writeFileSync(
    path.join(appRoot, 'index.html'),
    '<div id="root"></div><script type="module" src="/src/main.tsx"></script>\n',
  );

  fs.writeFileSync(
    path.join(appRoot, 'tsconfig.json'),
    `${JSON.stringify(
      {
        compilerOptions: {
          jsx: 'react-jsx',
          lib: ['ES2022', 'DOM'],
          module: 'ESNext',
          moduleResolution: 'Bundler',
          noEmit: true,
          skipLibCheck: true,
          strict: true,
          target: 'ES2022',
          types: ['node'],
        },
        include: ['src'],
      },
      null,
      2,
    )}\n`,
  );

  fs.writeFileSync(
    path.join(appRoot, 'src/main.tsx'),
    `import { Button, Card, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@frogbotai/ui'
import * as artifacts from '@frogbotai/ui/chat/artifacts'
import * as chat from '@frogbotai/ui/chat'
import { iconNames } from '@frogbotai/ui/icons/registry'
import { ThemeProvider } from '@frogbotai/ui/theme'
import * as tools from '@frogbotai/ui/chat/tools'
import '@frogbotai/ui/styles.css'
import { createRoot } from 'react-dom/client'

void [artifacts, iconNames, tools]

const adapter: chat.ChatPlatformAdapter = {
  loadManifest: async () => ({
    defaultAgent: 'local',
    agents: [{ slug: 'local', label: 'Local', source: 'config', defaultModel: 'openai/gpt-6-sol', models: ['openai/gpt-6-sol'] }],
    transcribe: false,
  }),
  createTransport: () => ({ sendMessages: async () => new ReadableStream(), reconnectToStream: async () => null }),
  listChats: async ({ page }) => ({ docs: [], page, totalDocs: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false }),
  getChat: async (id) => ({ id, agent: 'local' }),
  loadMessages: async () => ({ messages: [], queued: [] }),
}

createRoot(document.getElementById('root')!).render(
  <ThemeProvider mode="dark">
    <><chat.MessageList messages={[{ id: '1', role: 'assistant', parts: [{ type: 'text', text: 'Bundled chat' }] }]} /><chat.ChatProvider adapter={adapter}><chat.Chat agent="local" /></chat.ChatProvider><Card><Input aria-label="Message" /><Button>Send</Button></Card><Select defaultValue="one"><SelectTrigger aria-label="Choice"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="one">One</SelectItem></SelectContent></Select></>
  </ThemeProvider>,
)
`,
  );

  fs.writeFileSync(
    path.join(appRoot, 'tsconfig.strict.json'),
    `${JSON.stringify(
      {
        extends: './tsconfig.json',
        compilerOptions: { skipLibCheck: false },
        include: ['src/contract.tsx'],
      },
      null,
      2,
    )}\n`,
  );

  fs.writeFileSync(
    path.join(appRoot, 'src/contract.tsx'),
    `import type { ChatManifest, TurnState } from '@frogbotai/protocol'
import { type ChatPlatformAdapter, ModelSelector } from '@frogbotai/ui/chat'
import * as icons from '@frogbotai/ui/icons'
import { ThemeProvider } from '@frogbotai/ui/theme'
import '@frogbotai/ui/styles.css'

const manifest: ChatManifest = {
  defaultAgent: 'local',
  agents: [{ slug: 'local', label: 'Local', source: 'config', defaultModel: 'ollama/llama3', models: ['ollama/llama3'], profile: { name: 'Local' } }],
  transcribe: false,
}

const idle: TurnState = 'idle'

export const adapter: ChatPlatformAdapter = {
  loadManifest: async () => manifest,
  createTransport: () => ({ sendMessages: async () => new ReadableStream(), reconnectToStream: async () => null }),
  listChats: async ({ page }) => ({ docs: [], page, totalDocs: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false }),
  getChat: async (id) => ({ id, agent: 'local', channelThread: { account: 'main', thread: {} } }),
  loadMessages: async () => ({ messages: [], queued: [] }),
  loadTurnState: async () => idle,
}

export const wrongTurnState: Pick<ChatPlatformAdapter, 'loadTurnState'> = {
  // @ts-expect-error 'busy' is not a TurnState
  loadTurnState: async () => 'busy',
}

export const iconCount = Object.keys(icons).length

export const picker = (
  <ThemeProvider mode="dark">
    <ModelSelector
      models={[{ id: 'ollama/llama3', name: 'Llama 3', provider: 'ollama', providerName: 'My Ollama' }]}
      selectedModelId="ollama/llama3"
      onModelChange={() => {}}
      onReasoningChange={() => {}}
    />
  </ThemeProvider>
)
`,
  );

  writeOverrides(appRoot, {
    '@frogbotai/protocol': `file:./${protocolTarball}`,
    '@frogbotai/sdk': `file:./${sdkTarball}`,
  });

  run('pnpm', ['install', '--ignore-scripts'], appRoot);

  const store = fs.readdirSync(path.join(appRoot, 'node_modules/.pnpm'));

  assert.deepEqual(
    storeProblems(store),
    [],
    'installing @frogbotai/ui pulled in frogbot, Payload or Next',
  );

  run(
    'node',
    [
      '--input-type=module',
      '--eval',
      `const keys = Object.keys(await import('@frogbotai/protocol')); if (keys.length) throw new Error('@frogbotai/protocol exports values: ' + keys.join(', '))`,
    ],
    appRoot,
  );

  run(
    'node',
    ['node_modules/typescript/bin/tsc', '--noEmit', '-p', 'tsconfig.strict.json'],
    appRoot,
  );

  for (const subpath of nodeEntries) {
    const specifier = subpath === '.' ? '@frogbotai/ui' : `@frogbotai/ui/${subpath.slice(2)}`;
    run('node', ['--input-type=module', '--eval', `await import('${specifier}')`], appRoot);
  }

  run('pnpm', ['build'], appRoot);

  const bundle = fs
    .readdirSync(path.join(appRoot, 'dist/assets'))
    .filter((file) => file.endsWith('.js'))
    .map((file) => fs.readFileSync(path.join(appRoot, 'dist/assets', file), 'utf8'))
    .join('\n');

  console.log(
    `[test-ui-package] Vite smoke app JS: ${(zlib.gzipSync(bundle).length / 1024).toFixed(1)} KB gzipped`,
  );

  assert.match(bundle, /Bundled chat/);
  assert.match(bundle, /fb-chat__composer/);
  assert.ok(!bundle.includes('FrogBotSDKError'), './chat bundled @frogbotai/sdk');

  const bundledCss = fs
    .readdirSync(path.join(appRoot, 'dist/assets'))
    .filter((file) => file.endsWith('.css'))
    .map((file) => fs.readFileSync(path.join(appRoot, 'dist/assets', file), 'utf8'))
    .join('\n');

  assert.match(
    bundledCss,
    /^@layer frogbot-reset,\s*theme,\s*base,\s*components,\s*frogbot,\s*utilities;/,
  );

  assert.match(bundledCss, /html:not\(\[data-fb-ui-page\]\)\)?\s*\{[^}]*--color-bg:/);
  assert.match(bundledCss, /\[data-theme=["']?dark["']?\]/);
  assert.doesNotMatch(bundledCss, /--fb-(?:base|theme)-|light-dark\(|data-fb-theme/);

  for (const forbidden of ['process.env', 'FrogBot Pro', 'firmware.ai']) {
    assert.ok(!bundle.includes(forbidden), `the Vite bundle contains ${forbidden}`);
  }

  for (const specifier of [
    '@payloadcms/',
    '@tauri-apps/',
    '@capacitor/',
    'electron',
    'expo-',
    'next/',
  ]) {
    assert.doesNotMatch(
      bundle,
      new RegExp(`["'\`]${specifier}`),
      `the Vite bundle imports ${specifier}`,
    );
  }

  fs.writeFileSync(
    path.join(appRoot, 'src/icon.ts'),
    `export { MenuIcon } from '@frogbotai/ui/icons/menu'\n`,
  );

  fs.writeFileSync(
    path.join(appRoot, 'vite.icon.config.js'),
    `import { defineConfig } from 'vite'
export default defineConfig({ build: { lib: { entry: 'src/icon.ts', formats: ['es'] }, rollupOptions: { external: ['react', 'react/jsx-runtime'] } } })
`,
  );

  run('pnpm', ['vite', 'build', '--config', 'vite.icon.config.js'], appRoot);
  const iconBundle = fs
    .readdirSync(path.join(appRoot, 'dist'))
    .find((file) => file.endsWith('.js'));

  assert.ok(iconBundle);
  assert.ok(fs.statSync(path.join(appRoot, 'dist', iconBundle)).size < 4000);

  const nextApp = path.join(temporaryRoot, 'next-app');
  const companions = {
    '@frogbotai/gateway': 'packages/gateway',
    '@frogbotai/next': 'packages/next',
    '@frogbotai/sdk': 'packages/sdk',
    frogbot: 'packages/frogbot',
  };

  fs.mkdirSync(nextApp);
  run('pnpm', [...Object.keys(companions).flatMap((name) => ['--filter', name]), 'build']);

  const packed = {
    '@frogbotai/protocol': path.join(protocolPackRoot, protocolTarball),
    '@frogbotai/ui': path.join(temporaryRoot, tarball),
  };

  for (const [name, dir] of Object.entries(companions)) {
    const before = new Set(fs.readdirSync(nextApp));

    run('pnpm', ['pack', '--pack-destination', nextApp], path.join(repoRoot, dir));

    packed[name] = path.join(
      nextApp,
      fs.readdirSync(nextApp).find((file) => file.endsWith('.tgz') && !before.has(file)),
    );
  }

  const files = Object.fromEntries(
    Object.entries(packed).map(([name, file]) => [name, `file:${file}`]),
  );

  fs.writeFileSync(
    path.join(nextApp, 'package.json'),
    `${JSON.stringify(
      {
        name: 'frogbot-ui-next-smoke',
        private: true,
        type: 'module',
        dependencies: {
          '@frogbotai/next': files['@frogbotai/next'],
          '@frogbotai/ui': files['@frogbotai/ui'],
          frogbot: files.frogbot,
          next: '16.4.6',
          react: '19.3.1',
          'react-dom': '19.3.1',
        },
      },
      null,
      2,
    )}\n`,
  );

  writeOverrides(nextApp, files);
  run('pnpm', ['install', '--ignore-scripts'], nextApp);

  assert.deepEqual(
    fs
      .readdirSync(path.join(nextApp, 'node_modules/.pnpm'))
      .filter((entry) => entry.startsWith('@frogbotai+ui@')).length,
    1,
    'installing @frogbotai/ui with @frogbotai/next installed two copies of @frogbotai/ui',
  );

  console.log(
    '[test-ui-package] Packed exports, types, protocol contract, install graph, CSS, client directive, Node ESM, Vite consumption, and a single copy beside @frogbotai/next passed.',
  );
} finally {
  fs.rmSync(temporaryRoot, { recursive: true, force: true });
}
