import type { Config as PayloadConfig, PayloadEmailAdapter } from 'payload';

import { appIconEndpoints } from '../admin/appIcon/endpoints.js';
import { isFrogBotSettingsView, SETTINGS_VIEW } from '../admin/config/sanitize.js';
import { buildAgentEndpoints } from '../agents/endpoints.js';
import { CHAT_ARTIFACTS_SLUG } from '../artifacts/collection.js';
import { withArtifactContentStorage } from '../artifacts/contentStorage.js';
import { withArtifactRevisionClaims } from '../artifacts/revisionClaim.js';
import { localSignInEndpoint } from '../auth/localSignIn.js';
import { isSignInCollection } from '../auth/signIn/isSignInCollection.js';
import { buildChangesEndpoint } from '../changes/endpoint.js';
import { withChangeHooks } from '../changes/hooks.js';
import { buildManifestEndpoint } from '../chat/manifest.js';
import { sanitizeCollection } from '../collections/config/sanitize.js';
import type { Endpoint } from '../endpoints/types.js';
import {
  defaultAutonumberKeysCollection,
  defaultAutonumbersCollection,
} from '../fields/baseFields/autonumber/collection.js';
import { getBlockUses, sanitizeVectorFields } from '../fields/config/sanitizeVector.js';
import {
  wrapFieldRequestFunctions,
  wrapRichTextEditor,
} from '../fields/config/wrapRequestFunctions.js';
import { buildResumeEndpoints } from '../jobs/endpoints/resume.js';
import { pieceEmailAdapter } from '../pieces/email.js';
import { toPayloadConfig, toPayloadFields, toPayloadJobs } from '../seams/config.js';
import { buildSearchQueries } from '../search/graphQL.js';
import type { SearchCollection } from '../search/types.js';
import { withLocalizedRowRepair } from '../versions/repairLocalizedRows.js';
import { buildAdminConfig } from './buildAdminConfig.js';
import { defaultLogger } from './logger.js';
import { rootDefaults } from './rootValues.js';
import type { AutonumberEntry, AutonumberKeyDeclaration } from './sanitized.js';
import { buildTranslations } from './translations.js';
import type { FrogBotConfig } from './types.js';
import { wrapGraphQLExtension } from './wrapGraphQLExtension.js';
import {
  type AttachFrogBot,
  type ResolveFrogBot,
  wrapEndpointList,
  wrapJobs,
  wrapLocalization,
  wrapRootAccess,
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
  chatEnabled = false,
}: {
  config: FrogBotConfig;
  /** Chat is on, so agents get their admin pages. */
  chatEnabled?: boolean;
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
    withChangeHooks(
      sanitizeCollection(withAdminDefaults(collection), attachFrogBot, {
        mapVectorField,
        onAutonumber: (path, scope) =>
          autonumbers.push({ collection: collection.slug, path, ...(scope ? { scope } : {}) }),
        onAutonumberKey: (path, key) =>
          autonumberKeys.push({ collection: collection.slug, path, ...key }),
        resolveFrogBot,
        search: searchCollections.find(({ slug }) => slug === collection.slug)?.search,
      }),
    ),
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
    vm: _vm,
    ...payloadKeys
  } = config;

  const loggingLevels = { FrogBotError: false as const, ...payloadKeys.loggingLevels };

  const blockUses = getBlockUses({
    blocks: config.blocks,
    fieldLists: config.collections.map((collection) => collection.fields),
  });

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
                  locked: blockUses.get(block.slug)?.editable === false,
                  partlyLocked:
                    blockUses.get(block.slug)?.locked === true &&
                    blockUses.get(block.slug)?.editable === true,
                  mapVectorField,
                }),
              ),
            ),
          })),
        }
      : {}),
    collections,
    ...(config.editor
      ? { editor: wrapRichTextEditor(config.editor) as PayloadConfig['editor'] }
      : {}),
    hooks: wrapRootHooks(config.hooks, attachFrogBot),
    logger: config.logger ?? defaultLogger(),
    loggingLevels,
    ...(config.jobs ? { jobs: wrapJobs(toPayloadJobs(config.jobs), attachFrogBot) } : {}),
    ...(config.localization !== undefined
      ? { localization: wrapLocalization(config.localization, attachFrogBot) }
      : {}),
    routes: { ...config.routes, ...rootDefaults(config).routes },
    telemetry: false,
  };

  wrapRootAccess(out);

  if (out.localization) {
    const blocks = out.blocks ?? [];
    out.collections = collections.map((collection) => withLocalizedRowRepair(collection, blocks));
  }

  if (collections.some(isSignInCollection)) {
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

  const agentEndpoints = config.agents?.length ? buildAgentEndpoints() : [];
  const allEndpoints = [
    ...buildResumeEndpoints(),
    ...(config.endpoints || []),
    buildManifestEndpoint(),
    ...appIconEndpoints(),
    localSignInEndpoint,
    buildChangesEndpoint(),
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

  out.typescript = { ...config.typescript, autoGenerate: false };

  out.cookiePrefix = rootDefaults(config).cookiePrefix;

  out.custom = {
    ...out.custom,
    frogbot: { ...out.custom?.frogbot, autoLogin: config.admin?.autoLogin ?? false },
  };

  out.admin = buildAdminConfig({ config, chatEnabled, attachFrogBot });
  out.i18n = { ...config.i18n, translations: buildTranslations(config.i18n) };

  if (payloadPlugins?.length) out.plugins = payloadPlugins;
  if (storage.length) out.storage = storage;
  out.onInit = onInit;

  return out;
}
