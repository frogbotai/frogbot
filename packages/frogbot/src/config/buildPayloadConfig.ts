import type { Config as PayloadConfig, PayloadEmailAdapter } from 'payload';

import { appIconEndpoints } from '../admin/appIcon/endpoints.js';
import {
  CREATE_FIRST_USER_VIEW,
  fillViewMeta,
  isFrogBotSettingsView,
  navSections,
  sanitizeSettings,
  SETTINGS_VIEW,
  validateWeekStartsOn,
  wrapDashboard,
} from '../admin/config/sanitize.js';
import type { RootAdminMetaConfig } from '../admin/types.js';
import { buildAgentEndpoints } from '../agents/endpoints.js';
import { CHAT_ARTIFACTS_SLUG } from '../artifacts/collection.js';
import { withArtifactContentStorage } from '../artifacts/contentStorage.js';
import { withArtifactRevisionClaims } from '../artifacts/revisionClaim.js';
import { collectArtifactKinds } from '../artifacts/sanitize.js';
import { buildManifestEndpoint } from '../chat/manifest.js';
import { resolveUserSlug } from '../chat/resolveUserSlug.js';
import { sanitizeCollection } from '../collections/config/sanitize.js';
import type { Endpoint } from '../endpoints/types.js';
import {
  defaultAutonumberKeysCollection,
  defaultAutonumbersCollection,
} from '../fields/baseFields/autonumber/collection.js';
import { sanitizeVectorFields } from '../fields/config/sanitizeVector.js';
import { wrapFieldRequestFunctions } from '../fields/config/wrapRequestFunctions.js';
import { buildResumeEndpoints } from '../jobs/endpoints/resume.js';
import { pieceEmailAdapter } from '../pieces/email.js';
import { toPayloadConfig, toPayloadFields, toPayloadJobs } from '../seams/config.js';
import { buildSearchQueries } from '../search/graphQL.js';
import type { SearchCollection } from '../search/types.js';
import { withLocalizedRowRepair } from '../versions/repairLocalizedRows.js';
import type { AutonumberEntry, AutonumberKeyDeclaration } from './sanitized.js';
import { resolveSourceDir } from './sourceDir.js';
import type { FrogBotConfig } from './types.js';
import { wrapGraphQLExtension } from './wrapGraphQLExtension.js';
import {
  type AttachFrogBot,
  type ResolveFrogBot,
  wrapEndpointList,
  wrapJobs,
  wrapLivePreview,
  wrapLocalization,
  wrapRootHooks,
} from './wrapRequest.js';

const noopEmailAdapter: PayloadEmailAdapter<void> = ({ payload }) => ({
  name: 'frogbot-noop',
  defaultFromAddress: 'noop@frogbot.local',
  defaultFromName: 'FrogBot',
  sendEmail(message) {
    payload.logger.warn(
      `[frogbot] Email attempted without a configured adapter. To: '${String(message.to)}', Subject: '${String(message.subject)}'. ` +
        `Configure an email adapter to send real emails.`,
    );

    return Promise.resolve();
  },
});

const FROGBOT_TRANSLATIONS = {
  back: 'Back',
  chatDetail: 'Chat detail',
  chatDetailDescription:
    'How much of the assistant’s work your chats show. Normal folds each run of steps into one line you can open; Focus shows only the answers.',
  chatDetail_default: 'Agent default',
  chatDetail_focus: 'Focus',
  chatDetail_normal: 'Normal',
  chatDetail_verbose: 'Verbose',
  continueWith: 'Continue with {{label}}',
  or: 'or',
  panelAssignToMe: 'Assign to me',
  panelDateType: 'Type a date',
  panelDateTypeHint: "Type a date, try 'fri 3pm'",
  panelDate_clear: 'Clear',
  panelDate_nextWeek: 'Next week (Mon)',
  panelDate_today: 'Today',
  panelDate_tomorrow: 'Tomorrow',
  panelDate_weekLater: '+1 week',
  panelFewerFields: 'Show fewer fields',
  panelPersonYou: '(you)',
  panelMoreField: 'Show 1 more field',
  panelMoreFields: 'Show {{count}} more fields',
  signInAccessDenied: "Your account isn't allowed to use this app. Ask an admin.",
  signInSignUpClosed: "This app doesn't let new people sign up. Ask an admin to add you.",
  signInUnverifiedEmail: 'Verify your email with the provider, then try again.',
  signInExpired: 'That sign-in took too long. Try again.',
  signInFailed: 'Sign-in failed. Try again, or ask an admin.',
  toastAdded: '{{object}} added',
  toastAddedMany: '{{count}} {{objects}} added',
  toastChanged: '{{field}} changed to {{value}}',
  toastChangedMany: '{{count}} {{objects}} changed',
  toastChecked: '{{field}} checked',
  toastCleared: '{{field}} cleared',
  toastCompleted: '{{object}} completed',
  toastCompletedMany: '{{count}} {{objects}} completed',
  toastConflict: 'This {{object}} changed elsewhere. Reload',
  toastCouldNotAdd: "Couldn't add {{object}}",
  toastCouldNotCopy: "Couldn't copy the link",
  toastCouldNotLoad: "Couldn't load {{objects}}",
  toastCouldNotSave: "Couldn't save {{object}}",
  toastCouldNotSwitchAgent: "Couldn't switch the agent",
  toastCouldNotUndoMany: "Couldn't undo {{count}} changes",
  toastCouldNotUndoOne: "Couldn't undo 1 change",
  toastCouldNotUpload: "Couldn't upload the file",
  toastDeleted: '{{object}} deleted',
  toastDeletedMany: '{{count}} {{objects}} deleted',
  toastDuplicated: '{{object}} duplicated',
  toastFieldChanged: '{{field}} changed',
  toastLinkCopied: 'Link copied',
  toastMoved: 'Moved {{title}} to {{target}}',
  toastMovedMany: '{{count}} {{objects}} moved',
  toastNoAccess: "You don't have access to change this {{object}}",
  toastOffline: "You're offline",
  toastRecord: 'record',
  toastResized: 'Resized {{title}} to {{target}}',
  toastResizedMany: '{{count}} {{objects}} resized',
  toastRetry: 'Retry',
  toastUndo: 'Undo',
  toastUndoConflict: "Can't undo, the record changed",
  toastUnchecked: '{{field}} unchecked',
  toastUndoing: 'Undoing…',
  toastUnreachable: "Couldn't reach the server",
};

export function buildPayloadConfig({
  config,
  onInit,
  internalEndpoints = [],
  attachFrogBot,
  resolveFrogBot,
  searchCollections = [],
  autonumbers = [],
  autonumberKeys = [],
  storage = [],
}: {
  config: FrogBotConfig;
  onInit: NonNullable<PayloadConfig['onInit']>;
  internalEndpoints?: Endpoint[];
  attachFrogBot: AttachFrogBot;
  resolveFrogBot: ResolveFrogBot;
  searchCollections?: SearchCollection[];
  autonumbers?: AutonumberEntry[];
  autonumberKeys?: AutonumberKeyDeclaration[];
  storage?: NonNullable<PayloadConfig['storage']>;
}): PayloadConfig {
  const mapVectorField = config.db.mapVectorField;

  const settingsView = isFrogBotSettingsView(
    config.admin?.components?.views?.settings ?? SETTINGS_VIEW,
  );

  const withAdminDefaults = (collection: FrogBotConfig['collections'][number]) => {
    const defaults = {
      ...(collection.auth && !collection.admin?.icon ? { icon: 'people' } : {}),
      ...(settingsView && collection.admin?.settings ? { group: false as const } : {}),
    };

    return Object.keys(defaults).length > 0
      ? { ...collection, admin: { ...collection.admin, ...defaults } }
      : collection;
  };

  const collections = config.collections.map((collection) =>
    sanitizeCollection(withAdminDefaults(collection), attachFrogBot, {
      mapVectorField,
      onAutonumber: (path, scope) =>
        autonumbers.push({ collection: collection.slug, path, ...(scope ? { scope } : {}) }),
      onAutonumberKey: (path, key) =>
        autonumberKeys.push({ collection: collection.slug, path, ...key }),
      resolveFrogBot,
      search: searchCollections.find(({ slug }) => slug === collection.slug)?.search,
    }),
  );

  if (!collections.some((collection) => Boolean(collection.auth))) {
    collections.push(
      sanitizeCollection(
        {
          slug: 'users',
          authorship: false,
          custom: { frogbot: { internal: true } },
          admin: { icon: 'people', useAsTitle: 'name' },
          auth: { tokenExpiration: 7200 },
          fields: [{ name: 'name', type: 'text' }],
        },
        attachFrogBot,
        { mapVectorField, resolveFrogBot },
      ),
    );
  }

  if (autonumbers.length) {
    collections.push(
      sanitizeCollection(defaultAutonumbersCollection(), attachFrogBot, {
        mapVectorField,
        resolveFrogBot,
      }),
    );
  }

  if (autonumberKeys.length) {
    collections.push(
      sanitizeCollection(defaultAutonumberKeysCollection(), attachFrogBot, {
        mapVectorField,
        resolveFrogBot,
      }),
    );
  }

  const {
    _payloadPlugins: payloadPlugins,
    agents: _agents,
    ai: _ai,
    cli: _cli,
    connections: _connections,
    email: _email,
    memory: _memory,
    onInit: _onInit,
    plugins: _plugins,
    settings: _settings,
    storage: _storage,
    tools: _tools,
    ...payloadKeys
  } = config;

  const loggingLevels = { FrogBotError: false as const, ...payloadKeys.loggingLevels };

  const out: PayloadConfig = {
    ...toPayloadConfig(payloadKeys),
    ...(config.blocks
      ? {
          blocks: config.blocks.map((block) => ({
            ...block,
            fields: toPayloadFields(
              wrapFieldRequestFunctions(
                sanitizeVectorFields({
                  block: block.slug,
                  fields: block.fields,
                  mapVectorField,
                }),
              ),
            ),
          })),
        }
      : {}),
    collections,
    hooks: wrapRootHooks(config.hooks, attachFrogBot),
    loggingLevels,
    ...(config.jobs ? { jobs: wrapJobs(toPayloadJobs(config.jobs), attachFrogBot) } : {}),
    ...(config.localization !== undefined
      ? { localization: wrapLocalization(config.localization, attachFrogBot) }
      : {}),
    routes: {
      ...config.routes,
      admin: config.routes?.admin ?? '/',
    },
    telemetry: false,
  };

  if (out.localization) {
    const blocks = out.blocks ?? [];
    out.collections = collections.map((collection) => withLocalizedRowRepair(collection, blocks));
  }

  if (collections.some((collection) => collection.custom?.frogbot?.signInCollection)) {
    const adapter = config.db as PayloadConfig['db'];
    const db: PayloadConfig['db'] = {
      ...adapter,
      init(args) {
        const database = adapter.init(args);
        if (
          database.name === 'sqlite' &&
          (!('transactionOptions' in database) || !database.transactionOptions)
        ) {
          throw new Error(
            '[frogbot] SQLite signIn requires transactions. Remove transactionOptions: false or set transactionOptions: {} in sqliteAdapter().',
          );
        }

        return database;
      },
    };

    out.db = db;
  }

  if (collections.some((collection) => collection.slug === CHAT_ARTIFACTS_SLUG)) {
    out.db = withArtifactRevisionClaims(withArtifactContentStorage(out.db));
  }

  const userEndpoints: unknown = config.endpoints;
  const agentEndpoints = config.agents?.length ? buildAgentEndpoints() : [];
  const allEndpoints = [
    ...buildResumeEndpoints(),
    ...(Array.isArray(userEndpoints) ? (config.endpoints ?? []) : []),
    buildManifestEndpoint(),
    ...appIconEndpoints(),
    ...agentEndpoints,
    ...internalEndpoints,
  ];

  out.endpoints = wrapEndpointList(allEndpoints, attachFrogBot);

  if (config.graphQL || searchCollections.length) {
    const queries = wrapGraphQLExtension(config.graphQL?.queries, attachFrogBot);
    const mutations = wrapGraphQLExtension(config.graphQL?.mutations, attachFrogBot);

    const searchQueries = searchCollections.length
      ? buildSearchQueries({
          attachFrogBot,
          collections: searchCollections.map(({ slug }) => slug),
        })
      : undefined;

    const graphQL: PayloadConfig['graphQL'] = {
      ...config.graphQL,
      ...(searchQueries || queries
        ? {
            queries: (graphQLModule, context) => ({
              ...searchQueries?.(graphQLModule, context),
              ...queries?.(graphQLModule, context),
            }),
          }
        : {}),
      ...(mutations ? { mutations } : {}),
    };

    out.graphQL = graphQL;
  }

  out.email =
    config.email === undefined
      ? noopEmailAdapter
      : config.email instanceof Promise
        ? config.email.then(pieceEmailAdapter)
        : pieceEmailAdapter(config.email);

  out.typescript = {
    ...(config as { typescript?: Record<string, unknown> }).typescript,
    autoGenerate: false,
  };

  out.cookiePrefix = config.cookiePrefix ?? 'frogbot';

  const { admin } = config;
  const settings = sanitizeSettings(config.settings);
  const { dashboard, livePreview, weekStartsOn, ...adminRest } = admin ?? {};

  validateWeekStartsOn(weekStartsOn);
  const adaptedDashboard = dashboard ? wrapDashboard(dashboard, attachFrogBot) : undefined;
  const hasAdminSignIn = config.collections.some(
    ({ slug, auth }) =>
      typeof auth === 'object' && auth.signIn?.length && slug === resolveUserSlug(config),
  );

  const hasViewActions = config.collections.some((collection) =>
    collection.admin?.views?.slice(1).some((view) => view.components?.actions?.length),
  );

  const toolComponents = Object.fromEntries(
    (config.agents ?? []).flatMap((agent) => {
      const components = Object.fromEntries(
        (agent.tools ?? []).flatMap((tool) =>
          'component' in tool && tool.component !== undefined ? [[tool.slug, tool.component]] : [],
        ),
      );

      return Object.keys(components).length > 0 ? [[agent.slug, components]] : [];
    }),
  );

  const toolPanels = Object.fromEntries(
    (config.agents ?? []).flatMap((agent) => {
      const panels = Object.fromEntries(
        (agent.tools ?? []).flatMap((tool) =>
          'panel' in tool && tool.panel && tool.component !== undefined
            ? [[tool.slug, tool.panel]]
            : [],
        ),
      );

      return Object.keys(panels).length > 0 ? [[agent.slug, panels]] : [];
    }),
  );

  const artifactKinds = Object.fromEntries(
    collectArtifactKinds(config.agents).map(({ slug, label, icon, component }) => [
      slug,
      { Component: component, label, ...(icon ? { icon } : {}) },
    ]),
  );

  const chatAdditions = {
    ...(Object.keys(toolComponents).length > 0 ? { toolComponents } : {}),
    ...(Object.keys(toolPanels).length > 0 ? { toolPanels } : {}),
    ...(Object.keys(artifactKinds).length > 0 ? { artifactKinds } : {}),
  };

  const adminMeta: RootAdminMetaConfig = {
    defaultOGImageType: 'static',
    titleSuffix: '- FrogBot',
    ...admin?.meta,
    openGraph: {
      description:
        'FrogBot is an open-source AI agent framework you configure in one TypeScript file, then deploy anywhere or run as a Docker image.',
      siteName: 'FrogBot',
      ...admin?.meta?.openGraph,
    },
  };

  out.admin = {
    ...adminRest,
    ...(livePreview ? { livePreview: wrapLivePreview(livePreview, attachFrogBot) } : {}),
    ...(adaptedDashboard ? { dashboard: adaptedDashboard } : {}),
    components: {
      ...admin?.components,
      ...(hasViewActions
        ? {
            actions: [
              ...(admin?.components?.actions ?? []),
              '@frogbotai/ui/admin/rsc#CollectionViewActions',
            ],
          }
        : {}),
      ...(hasAdminSignIn
        ? {
            afterLogin: [
              ...(admin?.components?.afterLogin ?? []),
              '@frogbotai/ui/admin/rsc#SignInButtons',
            ],
          }
        : {}),
      ...(admin?.components?.chat || Object.keys(chatAdditions).length > 0
        ? { chat: { ...admin?.components?.chat, ...chatAdditions } }
        : {}),
      Nav: admin?.components?.Nav ?? '@frogbotai/ui/admin/rsc#FrogBotNav',
      ...navSections(admin?.components?.navSections),
      providers: [
        '@frogbotai/ui/admin/rsc#ViewerTimeProvider',
        ...(admin?.components?.providers ?? []),
        '@frogbotai/ui/admin#StepNavReset',
      ],
      graphics: {
        Icon: '@frogbotai/ui/admin/rsc#FrogBotIcon',
        Logo: '@frogbotai/ui/admin/rsc#FrogBotLogo',
        ...admin?.components?.graphics,
      },
      views: Object.fromEntries(
        Object.entries({
          ...admin?.components?.views,
          ...(hasAdminSignIn
            ? {
                createFirstUser:
                  admin?.components?.views?.createFirstUser ?? CREATE_FIRST_USER_VIEW,
              }
            : {}),
          settings: admin?.components?.views?.settings ?? SETTINGS_VIEW,
        }).map(([key, view]) => [
          key,
          key === 'account' ||
          key === 'dashboard' ||
          view === CREATE_FIRST_USER_VIEW ||
          typeof view !== 'object' ||
          view === null ||
          Array.isArray(view)
            ? view
            : fillViewMeta(view, adminMeta),
        ]),
      ),
    },
    meta: adminMeta,
    custom: {
      frogbot: { dateFormatSet: admin?.dateFormat !== undefined, weekStartsOn },
    },
    importMap: {
      baseDir: resolveSourceDir(process.cwd()),
      ...admin?.importMap,
      autoGenerate: false,
    },
    ...{ settings },
  };

  const i18n = (
    config as {
      i18n?: {
        supportedLanguages?: Record<string, unknown>;
        translations?: Record<string, Record<string, Record<string, unknown>> | undefined>;
      } & Record<string, unknown>;
    }
  ).i18n;

  const languages = new Set([
    'en',
    ...Object.keys(i18n?.supportedLanguages ?? {}),
    ...Object.keys(i18n?.translations ?? {}),
  ]);

  const translations = Object.fromEntries(
    [...languages].map((language) => {
      const own = i18n?.translations?.[language];

      return [
        language,
        {
          ...own,
          frogbot: { ...FROGBOT_TRANSLATIONS, ...own?.frogbot },
          ...(language === 'en'
            ? {
                general: { payloadSettings: 'FrogBot Settings', ...own?.general },
                upload: { pasteURL: 'Paste link', ...own?.upload },
              }
            : {}),
        },
      ];
    }),
  );

  out.i18n = { ...i18n, translations };

  if (payloadPlugins?.length) out.plugins = payloadPlugins;
  if (storage.length) out.storage = storage;
  out.onInit = onInit;

  return out;
}
