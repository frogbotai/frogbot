import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { defineConfig, devices } from '@playwright/test';

import { testPort, testPortOffset } from '../__helpers/shared/testPorts';
import { freeStalePorts } from './__helpers/freeStalePorts';
import type { QuestionOptions } from './__helpers/questionTest';
import { signedOut as signedOutState, type SignInOptions } from './__helpers/signIn';
import { stopServersOnSignal } from './__helpers/stopServersOnSignal';
import {
  imagePort as aiMediaImagePort,
  videoPort as aiMediaVideoPort,
} from './fixtures/ai-media/shared';
import { researchPort as deepResearchModelPort } from './fixtures/deep-research/shared';
import { dojoBuildEnv, dojoEnv } from './fixtures/dojo/shared';
import { firstUserFields, signInOnly } from './fixtures/sign-in/shared';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(dirname, '..', '..');
const frogbotBin = path.join(repoRoot, 'packages', 'frogbot', 'bin.js');
const resetDatabaseScript = path.join(dirname, 'resetDatabase.mjs');
const buildFixturesScript = path.join(dirname, 'buildFixtures.mjs');
const slotScript = path.join(repoRoot, 'scripts', 'lib', 'slot.mjs');

const dev = process.env.FROGBOT_BROWSER_DEV === '1';

process.env.FROGBOT_TEST_PORT_OFFSET = String(testPortOffset);
process.env.TZ = 'UTC';

stopServersOnSignal();

const selectedProjects = new Set<string>();
let collectingProjects = false;

for (const argument of process.argv.slice(2)) {
  if (argument === '--') break;

  if (argument === '--project') {
    collectingProjects = true;
    continue;
  }

  if (argument.startsWith('--project=')) {
    selectedProjects.add(argument.slice('--project='.length).toLocaleLowerCase());
    collectingProjects = true;
    continue;
  }

  if (argument.startsWith('-')) {
    collectingProjects = false;
    continue;
  }

  if (collectingProjects) selectedProjects.add(argument.toLocaleLowerCase());
}

const startAllServers =
  selectedProjects.size === 0 || [...selectedProjects].some((project) => project.includes('*'));

type Fixture = {
  dir: string;
  cli: 'frogbot' | 'next';
  env: Record<string, string>;
};

const fixtures = {
  question: {
    dir: path.join(dirname, 'fixtures', 'question'),
    cli: 'next',
    env: { FROGBOT_SECRET: 'browser-question-secret' },
  },
  'custom-field': {
    dir: path.join(dirname, 'fixtures', 'custom-field'),
    cli: 'frogbot',
    env: { FROGBOT_SECRET: 'browser-test-secret' },
  },
  blank: {
    dir: path.join(repoRoot, 'templates', 'blank'),
    cli: 'frogbot',
    env: { FROGBOT_SECRET: 'browser-test-secret', OPENAI_API_KEY: 'browser-test-key' },
  },
  'rich-text': {
    dir: path.join(repoRoot, 'test', 'e2e', 'fixtures', 'rich-text'),
    cli: 'frogbot',
    env: { FROGBOT_SECRET: 'browser-test-secret' },
  },
  'ai-media': {
    dir: path.join(dirname, 'fixtures', 'ai-media'),
    cli: 'next',
    env: { FROGBOT_SECRET: 'browser-ai-media-secret' },
  },
  'deep-research': {
    dir: path.join(dirname, 'fixtures', 'deep-research'),
    cli: 'next',
    env: { FROGBOT_SECRET: 'browser-deep-research-secret' },
  },
  'chat-assets': {
    dir: path.join(dirname, 'fixtures', 'chat-assets'),
    cli: 'next',
    env: { FROGBOT_SECRET: 'browser-chat-assets-secret' },
  },
  'live-preview': {
    dir: path.join(dirname, 'fixtures', 'live-preview'),
    cli: 'frogbot',
    env: { FROGBOT_SECRET: 'browser-test-secret' },
  },
  'plugin-wrappers': {
    dir: path.join(repoRoot, 'test', 'e2e', 'fixtures', 'plugin-wrappers'),
    cli: 'frogbot',
    env: { FROGBOT_SECRET: 'browser-test-secret', NODE_PATH: '' },
  },
  dojo: {
    dir: path.join(dirname, 'fixtures', 'dojo'),
    cli: 'next',
    env: { FROGBOT_SECRET: 'browser-dojo-secret', ...dojoBuildEnv },
  },
  'sign-in': {
    dir: path.join(dirname, 'fixtures', 'sign-in'),
    cli: 'next',
    env: { FROGBOT_SECRET: 'browser-sign-in-secret' },
  },
  saml: {
    dir: path.join(dirname, 'fixtures', 'saml'),
    cli: 'next',
    env: { FROGBOT_SECRET: 'browser-saml-secret' },
  },
  'roles-synced': {
    dir: path.join(dirname, 'fixtures', 'roles-synced'),
    cli: 'frogbot',
    env: { FROGBOT_SECRET: 'browser-roles-synced-secret' },
  },
  'header-slots': {
    dir: path.join(dirname, 'fixtures', 'header-slots'),
    cli: 'frogbot',
    env: { FROGBOT_SECRET: 'browser-header-slots-secret' },
  },
  'multi-tenant': {
    dir: path.join(dirname, 'fixtures', 'multi-tenant'),
    cli: 'frogbot',
    env: { FROGBOT_SECRET: 'browser-multi-tenant-secret' },
  },
  forms: {
    dir: path.join(dirname, 'fixtures', 'forms'),
    cli: 'frogbot',
    env: { FROGBOT_SECRET: 'browser-forms-secret' },
  },
  crm: {
    dir: path.join(repoRoot, 'templates', 'crm'),
    cli: 'frogbot',
    env: { FROGBOT_SECRET: 'browser-test-secret', OPENAI_API_KEY: 'browser-test-key' },
  },
  agency: {
    dir: path.join(repoRoot, 'templates', 'agency'),
    cli: 'frogbot',
    env: { FROGBOT_SECRET: 'browser-test-secret', OPENAI_API_KEY: 'browser-test-key' },
  },
  asana: {
    dir: path.join(repoRoot, 'templates', 'asana'),
    cli: 'frogbot',
    env: { FROGBOT_SECRET: 'browser-test-secret', OPENAI_API_KEY: 'browser-test-key' },
  },
} satisfies Record<string, Fixture>;

type Server = {
  fixture: keyof typeof fixtures;
  port: number;
  database: string;
  devServer?: string;
  readyPath?: string;
  env?: Record<string, string>;
  modelPort?: number;
  seed?: string;
};

const chatProviderPort = testPort(3126);

const questionServer = (port: number, database: string, modelPort: number): Server => ({
  fixture: 'question',
  port,
  database,
  modelPort,
  env: { BROWSER_MODEL_URL: `http://127.0.0.1:${modelPort}/v1` },
});

const servers: Record<string, Server> = {
  question: questionServer(testPort(3127), 'frogbot.db', testPort(3129)),
  'question-firefox': {
    ...questionServer(testPort(3130), 'frogbot.firefox.db', testPort(3131)),
    devServer: 'question',
  },
  'question-webkit': {
    ...questionServer(testPort(3132), 'frogbot.webkit.db', testPort(3133)),
    devServer: 'question',
  },
  'custom-field': {
    fixture: 'custom-field',
    port: testPort(3112),
    database: 'frogbot.custom-field.browser.db',
  },
  'custom-field-firefox': {
    fixture: 'custom-field',
    port: testPort(3134),
    database: 'frogbot.custom-field-firefox.browser.db',
    devServer: 'custom-field',
  },
  'custom-field-webkit': {
    fixture: 'custom-field',
    port: testPort(3135),
    database: 'frogbot.custom-field-webkit.browser.db',
    devServer: 'custom-field',
  },
  blank: { fixture: 'blank', port: testPort(3111), database: 'frogbot.browser.db' },
  'rich-text': { fixture: 'rich-text', port: testPort(3113), database: 'rich-text.browser.db' },
  'chat-assets': {
    fixture: 'chat-assets',
    port: testPort(3125),
    database: 'frogbot.db',
    env: { BROWSER_PROVIDER_URL: `http://localhost:${chatProviderPort}/v1` },
  },
  'chat-assets-firefox': {
    fixture: 'chat-assets',
    port: testPort(3136),
    database: 'frogbot.firefox.db',
    devServer: 'chat-assets',
    env: { BROWSER_PROVIDER_URL: `http://localhost:${chatProviderPort}/v1` },
  },
  'chat-assets-webkit': {
    fixture: 'chat-assets',
    port: testPort(3137),
    database: 'frogbot.webkit.db',
    devServer: 'chat-assets',
    env: { BROWSER_PROVIDER_URL: `http://localhost:${chatProviderPort}/v1` },
  },
  'live-preview': { fixture: 'live-preview', port: testPort(3114), database: 'frogbot.browser.db' },
  'ai-media': {
    fixture: 'ai-media',
    port: testPort(3158),
    database: 'frogbot.db',
    modelPort: testPort(3159),
  },
  'deep-research': {
    fixture: 'deep-research',
    port: testPort(3152),
    database: 'frogbot.db',
    modelPort: testPort(3153),
  },
  'plugin-seo': {
    fixture: 'plugin-wrappers',
    port: testPort(3128),
    database: 'plugin-wrappers.browser.db',
    readyPath: '/admin',
  },
  'plugin-import-export': {
    fixture: 'plugin-wrappers',
    port: testPort(3142),
    database: 'plugin-import-export.browser.db',
    readyPath: '/admin',
  },
  dojo: { fixture: 'dojo', port: testPort(3138), database: 'frogbot.db', env: dojoEnv },
  'first-user-blank': {
    fixture: 'blank',
    port: testPort(3139),
    database: 'frogbot.first-user.browser.db',
  },
  'sign-in-passwords': {
    fixture: 'sign-in',
    port: testPort(3140),
    database: 'frogbot.passwords.db',
  },
  'sign-in-only': {
    fixture: 'sign-in',
    port: testPort(3141),
    database: 'frogbot.sign-in-only.db',
    env: { SIGN_IN_SETUP: signInOnly },
  },
  'first-user-fields': {
    fixture: 'sign-in',
    port: testPort(3148),
    database: 'frogbot.first-user-fields.db',
    env: { SIGN_IN_SETUP: firstUserFields },
  },
  'sign-in-two-factor': {
    fixture: 'sign-in',
    port: testPort(3147),
    database: 'frogbot.two-factor.db',
  },
  'linked-accounts': {
    fixture: 'sign-in',
    port: testPort(3146),
    database: 'frogbot.linked-accounts.db',
  },
  saml: { fixture: 'saml', port: testPort(3155), database: 'frogbot.saml.db' },
  'saml-firefox': {
    fixture: 'saml',
    port: testPort(3156),
    database: 'frogbot.saml-firefox.db',
    devServer: 'saml',
  },
  'saml-webkit': {
    fixture: 'saml',
    port: testPort(3157),
    database: 'frogbot.saml-webkit.db',
    devServer: 'saml',
  },
  'header-slots': {
    fixture: 'header-slots',
    port: testPort(3150),
    database: 'frogbot.header-slots.db',
  },
  'multi-tenant': {
    fixture: 'multi-tenant',
    port: testPort(3159),
    database: 'frogbot.multi-tenant.db',
  },
  forms: { fixture: 'forms', port: testPort(3143), database: 'frogbot.forms.db' },
  'roles-synced': {
    fixture: 'roles-synced',
    port: testPort(3149),
    database: 'frogbot.roles-synced.db',
  },
  crm: {
    fixture: 'crm',
    port: testPort(3144),
    database: 'frogbot.crm.browser.db',
    seed: path.join(dirname, 'fixtures', 'crm', 'seed.ts'),
  },
  agency: {
    fixture: 'agency',
    port: testPort(3151),
    database: 'frogbot.agency.browser.db',
    seed: path.join(dirname, 'fixtures', 'agency', 'seed.ts'),
  },
  asana: {
    fixture: 'asana',
    port: testPort(3145),
    database: 'frogbot.asana.browser.db',
    seed: path.join(dirname, 'fixtures', 'asana', 'seed.ts'),
  },
};

if (!dev && process.env.TEST_WORKER_INDEX === undefined) {
  freeStalePorts(
    [
      chatProviderPort,
      deepResearchModelPort,
      aiMediaImagePort,
      aiMediaVideoPort,
      ...Object.values(servers).flatMap(({ port, modelPort }) =>
        modelPort ? [port, modelPort] : [port],
      ),
    ],
    repoRoot,
  );
}

const serverFor = (project: string) => (dev && servers[project].devServer) || project;

const browsers = {
  chromium: { ...devices['Desktop Chrome'], channel: 'chromium' },
  firefox: devices['Desktop Firefox'],
  webkit: devices['Desktop Safari'],
};

const authFile = (server: string) => path.join(dirname, '.auth', `${server}.json`);

const setupProject = (server: string, signInOptions: SignInOptions = {}) => ({
  name: `${server}-setup`,
  testMatch: 'auth.setup.ts',
  use: {
    ...browsers.chromium,
    baseURL: `http://localhost:${servers[server].port}`,
    signInOptions,
    authFile: authFile(server),
  },
});

const project = ({
  name,
  browser = 'chromium',
  testMatch,
  grep,
  signedOut = false,
}: {
  name: string;
  browser?: keyof typeof browsers;
  testMatch: string | string[];
  grep?: RegExp;
  signedOut?: boolean;
}) => {
  const server = serverFor(name);
  const { port, modelPort } = servers[server];

  return {
    name,
    testMatch,
    ...(grep ? { grep } : {}),
    ...(signedOut ? { retries: 0 } : {}),
    dependencies: signedOut ? [] : [`${server}-setup`],
    workers: 1,
    use: {
      ...browsers[browser],
      baseURL: `http://localhost:${port}`,
      storageState: signedOut ? signedOutState : authFile(server),
      ...(modelPort ? { modelPort } : {}),
    },
  };
};

const afterProject = (previous: string, options: Parameters<typeof project>[0]) => {
  const next = project(options);

  return { ...next, dependencies: [...next.dependencies, previous] };
};

const crossBrowserQuestionSpecs = [
  'reasoningSelector.browser.spec.ts',
  'modelSelector.browser.spec.ts',
  'breadcrumbs.browser.spec.ts',
  'topBarPhone.browser.spec.ts',
];

const composerSpecs = ['composer.browser.spec.ts', 'composerEdges.browser.spec.ts'];

const signInOptions: Record<string, SignInOptions> = {
  'rich-text': { adminRoute: '/admin' },
  'plugin-seo': { adminRoute: '/admin' },
  'plugin-import-export': { adminRoute: '/admin' },
};

const testProjects = [
  project({
    name: 'question',
    testMatch: [
      'question.browser.spec.ts',
      'agentPages.browser.spec.ts',
      'reasoningSelector.browser.spec.ts',
      'modelSelector.browser.spec.ts',
      'modelAllowlist.browser.spec.ts',
      'modelChips.browser.spec.ts',
      'channelChat.browser.spec.ts',
      'chatDetail.browser.spec.ts',
      'chatTodos.browser.spec.ts',
      'chatErrors.browser.spec.ts',
      'chatPin.browser.spec.ts',
      'messagesOverride.browser.spec.ts',
      'breadcrumbs.browser.spec.ts',
      'topBarPhone.browser.spec.ts',
      'phoneTouch.browser.spec.ts',
      'navSections.browser.spec.ts',
      'money.browser.spec.ts',
      'fieldCell.browser.spec.ts',
      'optionColors.browser.spec.ts',
      'simpleKinds.browser.spec.ts',
      'systemFields.browser.spec.ts',
      'virtualPaths.browser.spec.ts',
      'aiField.browser.spec.ts',
      'apiKeys.browser.spec.ts',
      'themeTokens.browser.spec.ts',
      'viewActions.browser.spec.ts',
      'commandPalette.browser.spec.ts',
      'calendarGestures.browser.spec.ts',
      'calendarTimeZone.browser.spec.ts',
      'calendarTray.browser.spec.ts',
      'timeline.browser.spec.ts',
      'board.browser.spec.ts',
      'viewStates.browser.spec.ts',
      'boardFirst.browser.spec.ts',
      'recordSelection.browser.spec.ts',
      'bulkBar.browser.spec.ts',
      'listRangeSelect.browser.spec.ts',
      'viewsMobile.browser.spec.ts',
      'cellEditKinds.browser.spec.ts',
      'colorField.browser.spec.ts',
      'galleryCard.browser.spec.ts',
      'webSearchCard.browser.spec.ts',
    ],
  }),
  project({ name: 'question-firefox', browser: 'firefox', testMatch: crossBrowserQuestionSpecs }),
  project({
    name: 'question-webkit',
    browser: 'webkit',
    testMatch: [...crossBrowserQuestionSpecs, 'phoneTouch.browser.spec.ts'],
  }),
  project({ name: 'rich-text', testMatch: 'richText.browser.spec.ts' }),
  project({
    name: 'ai-media',
    testMatch: [
      'aiMedia.browser.spec.ts',
      'aiMediaGallery.browser.spec.ts',
      'aiMediaVideo.browser.spec.ts',
    ],
  }),
  project({
    name: 'deep-research',
    testMatch: ['deepResearch.browser.spec.ts', 'documentToolbar.browser.spec.ts'],
  }),
  project({
    name: 'custom-field',
    testMatch: [
      'customField.browser.spec.ts',
      'adminTheme.browser.spec.ts',
      'themeOverrides.browser.spec.ts',
      'cssLayers.browser.spec.ts',
      'payloadDialog.browser.spec.ts',
      'recordPanelBody.browser.spec.ts',
      'recordPanelPickers.browser.spec.ts',
      'recordPanelMotion.browser.spec.ts',
      'recordPanelSlots.browser.spec.ts',
      'recordPanelEdges.browser.spec.ts',
      'sidePanelMatrix.browser.spec.ts',
      'buttonPadding.browser.spec.ts',
    ],
  }),
  project({
    name: 'blank',
    testMatch: [
      'adminErrors.browser.spec.ts',
      'attachments.browser.spec.ts',
      'avatarInitials.browser.spec.ts',
      'boxSizing.browser.spec.ts',
      'composerInsert.browser.spec.ts',
      'composerSize.browser.spec.ts',
      'dictation.browser.spec.ts',
      'displayColumns.browser.spec.ts',
      'generalPicker.browser.spec.ts',
      'iconGeometry.browser.spec.ts',
      'interactionPolish.browser.spec.ts',
      'listControls.browser.spec.ts',
      'messageMarkdown.browser.spec.ts',
      'messageSize.browser.spec.ts',
      'navShell.browser.spec.ts',
      'navStandalone.browser.spec.ts',
      'recordPanelUpload.browser.spec.ts',
      'chatRowHover.browser.spec.ts',
      'requiredFieldsInfo.browser.spec.ts',
      'settingsShell.browser.spec.ts',
      'slideMotion.browser.spec.ts',
      'toolLineTitle.browser.spec.ts',
      'uiParity.browser.spec.ts',
    ],
  }),
  project({
    name: 'chat-assets',
    testMatch: [
      'chatAssets.browser.spec.ts',
      'chatPin.browser.spec.ts',
      'pageSandbox.browser.spec.ts',
      'pageResourceHints.browser.spec.ts',
      'pcmChunks.browser.spec.ts',
      ...composerSpecs,
    ],
  }),
  afterProject('chat-assets', {
    name: 'chat-assets-firefox',
    browser: 'firefox',
    testMatch: composerSpecs,
  }),
  afterProject('chat-assets-firefox', {
    name: 'chat-assets-webkit',
    browser: 'webkit',
    testMatch: [...composerSpecs, 'pageResourceHints.browser.spec.ts'],
  }),
  project({
    name: 'custom-field-firefox',
    browser: 'firefox',
    testMatch: ['cssLayers.browser.spec.ts', 'slideMotion.browser.spec.ts'],
  }),
  project({
    name: 'custom-field-webkit',
    browser: 'webkit',
    testMatch: ['cssLayers.browser.spec.ts', 'slideMotion.browser.spec.ts'],
  }),
  project({
    name: 'live-preview',
    testMatch: [
      'accountMenu.browser.spec.ts',
      'agentOpensPreview.browser.spec.ts',
      'livePreview.browser.spec.ts',
      'recordPanelPreview.browser.spec.ts',
    ],
  }),
  project({ name: 'plugin-seo', testMatch: 'seoFields.browser.spec.ts' }),
  project({ name: 'plugin-import-export', testMatch: 'importMapping.browser.spec.ts' }),
  project({ name: 'sign-in-two-factor', testMatch: 'twoFactor.browser.spec.ts', signedOut: true }),
  project({ name: 'linked-accounts', testMatch: 'linkedAccounts.browser.spec.ts' }),
  ...(['chromium', 'firefox', 'webkit'] as const).map((browser) =>
    project({
      name: browser === 'chromium' ? 'saml' : `saml-${browser}`,
      browser,
      testMatch: 'saml.browser.spec.ts',
      signedOut: true,
    }),
  ),
  project({ name: 'roles-synced', testMatch: 'rolesSynced.browser.spec.ts' }),
  project({
    name: 'header-slots',
    testMatch: ['headerSlots.browser.spec.ts', 'bulkDelete.browser.spec.ts'],
  }),
  project({ name: 'multi-tenant', testMatch: 'multiTenant.browser.spec.ts' }),
  project({
    name: 'forms',
    testMatch: [
      'forms.browser.spec.ts',
      'formBuilder.browser.spec.ts',
      'formEmbed.browser.spec.ts',
    ],
  }),
  project({
    name: 'crm',
    testMatch: [
      'cellCopy.browser.spec.ts',
      'cellEdit.browser.spec.ts',
      'cellMenus.browser.spec.ts',
      'comments.browser.spec.ts',
      'crm.browser.spec.ts',
      'mentions.browser.spec.ts',
      'gallery.browser.spec.ts',
      'listGrid.browser.spec.ts',
      'listGridFit.browser.spec.ts',
      'listGridWidths.browser.spec.ts',
      'listBulkDelete.browser.spec.ts',
      'listGrouping.browser.spec.ts',
      'listInlineAdd.browser.spec.ts',
      'listFilters.browser.spec.ts',
      'listPhoneRows.browser.spec.ts',
      'listStates.browser.spec.ts',
      'listSticky.browser.spec.ts',
      'listSummary.browser.spec.ts',
      'notifications.browser.spec.ts',
      'readOnlyFields.browser.spec.ts',
      'recordPanel.browser.spec.ts',
      'titleLink.browser.spec.ts',
      'views.browser.spec.ts',
    ],
  }),
  project({
    name: 'agency',
    testMatch: ['agency.browser.spec.ts', 'fieldDescription.browser.spec.ts'],
  }),
  project({
    name: 'asana',
    testMatch: [
      'asana.browser.spec.ts',
      'asanaPolish.browser.spec.ts',
      'driveLayout.browser.spec.ts',
      'driveShare.browser.spec.ts',
      'navSidebar.browser.spec.ts',
      'recordDates.browser.spec.ts',
    ],
  }),
  project({
    name: 'dojo',
    testMatch: [
      'chatGutter.browser.spec.ts',
      'chatPageScroll.browser.spec.ts',
      'chatPin.browser.spec.ts',
      'chatScrubber.browser.spec.ts',
      'chatSend.browser.spec.ts',
      'chatWorkingTime.browser.spec.ts',
      'dojoBadge.browser.spec.ts',
    ],
  }),
  ...[
    { name: 'first-user-blank', grep: /@blank/ },
    { name: 'sign-in-passwords', grep: /@passwords/ },
    { name: 'sign-in-only', grep: /@sign-in-only/ },
    { name: 'first-user-fields', grep: /@fields/ },
  ].map((options) =>
    project({ ...options, testMatch: 'firstUser.browser.spec.ts', signedOut: true }),
  ),
];

const withDependencies = (names: Set<string>): Set<string> => {
  const next = new Set(names);

  for (const { name, dependencies } of testProjects) {
    if (names.has(name)) dependencies.forEach((dependency) => next.add(dependency));
  }

  return next.size === names.size ? next : withDependencies(next);
};

const runProjects = withDependencies(selectedProjects);

const selectedServers = [
  ...new Set(
    testProjects
      .filter(
        ({ name }) =>
          startAllServers || runProjects.has(name) || runProjects.has(`${serverFor(name)}-setup`),
      )
      .map(({ name }) => serverFor(name)),
  ),
];

const quoted = (...parts: string[]) => parts.map((part) => JSON.stringify(part)).join(' ');

const nextBin = (fixture: Fixture) =>
  createRequire(path.join(fixture.dir, 'package.json')).resolve('next/dist/bin/next');

const schemaDatabase = (fixture: Fixture) =>
  path.join(fixture.dir, '.next', 'frogbot-browser', 'schema.db');

const webServer = (name: string) => {
  const { fixture: fixtureName, port, database, readyPath = '', env, seed } = servers[name];
  const fixture: Fixture = fixtures[fixtureName];
  const reset = dev ? [database] : [database, schemaDatabase(fixture)];
  const serve = dev
    ? [nextBin(fixture), 'dev', '--webpack']
    : [nextBin(fixture), 'start', '--keepAliveTimeout', '600000'];

  return {
    name,
    command: [
      `node ${quoted(resetDatabaseScript, ...reset)}`,
      ...(seed ? [`node ${quoted(frogbotBin, 'run', seed)}`] : []),
      ...(dev && fixture.cli === 'frogbot'
        ? [`node ${quoted(frogbotBin, 'generate:importmap')}`]
        : []),
      `node ${quoted(...serve)}`,
    ].join(' && '),
    cwd: fixture.dir,
    url: `http://localhost:${port}${readyPath}`,
    reuseExistingServer: dev && !process.env.CI,
    timeout: dev ? 180_000 : 60_000,
    stdout: 'ignore' as const,
    stderr: 'pipe' as const,
    env: {
      ...fixture.env,
      ...env,
      PORT: String(port),
      DATABASE_URL: `file:./${database}`,
      NEXT_TELEMETRY_DISABLED: '1',
      TZ: 'UTC',
    },
  };
};

const chatProvider = {
  name: 'chat-provider',
  command: 'node test/browser/fixtures/chat-assets/provider.mjs',
  cwd: repoRoot,
  url: `http://localhost:${chatProviderPort}/health`,
  reuseExistingServer: false,
  timeout: 30_000,
  env: { PORT: String(chatProviderPort) },
};

const selectedFixtures = [...new Set(selectedServers.map((name) => servers[name].fixture))].map(
  (name) => {
    const { dir, env } = fixtures[name];

    return { name, dir, env };
  },
);

const buildServer = {
  name: 'build',
  command: `node ${quoted(buildFixturesScript)}`,
  cwd: repoRoot,
  wait: { stdout: /^ready$/m },
  timeout: 20 * 60_000,
  stdout: 'pipe' as const,
  stderr: 'pipe' as const,
  env: { FROGBOT_BROWSER_FIXTURES: JSON.stringify(selectedFixtures), NEXT_TELEMETRY_DISABLED: '1' },
};

const slotServer = {
  name: 'slot',
  command: `node ${quoted(slotScript, 'browser')}`,
  cwd: repoRoot,
  wait: { stdout: /^ready$/m },
  timeout: 4 * 60 * 60_000,
  stdout: 'pipe' as const,
  stderr: 'pipe' as const,
};

export default defineConfig<{ signInOptions: SignInOptions; authFile: string }, QuestionOptions>({
  testDir: dirname,
  testMatch: '*.browser.spec.ts',
  outputDir: path.join(dirname, 'test-results'),
  fullyParallel: false,
  workers: dev ? 1 : 4,
  maxFailures: process.env.CI ? undefined : 3,
  retries: process.env.CI ? 2 : 0,
  reporter: [['list', { printSteps: true }], ['./shardByDuration.ts']],
  timeout: 30_000,
  expect: { timeout: 5_000 },
  use: {
    timezoneId: 'UTC',
    trace: 'retain-on-failure',
    screenshot: 'off',
    video: 'off',
  },
  projects: [
    ...[
      ...new Set(
        testProjects
          .filter(({ dependencies }) => dependencies.length)
          .map(({ name }) => serverFor(name)),
      ),
    ].map((server) => setupProject(server, signInOptions[server])),
    ...testProjects,
  ],
  webServer: [
    slotServer,
    ...(dev || selectedFixtures.length === 0 ? [] : [buildServer]),
    ...(selectedServers.some((name) => servers[name].fixture === 'chat-assets')
      ? [chatProvider]
      : []),
    ...selectedServers.map(webServer),
  ],
});
