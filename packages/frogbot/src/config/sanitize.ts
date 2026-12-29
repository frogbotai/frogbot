import { buildConfig as payloadBuildConfig, type Payload } from 'payload';

import {
  sanitizeSettings,
  validateAppIcon,
  validateFaviconUrl,
  validateWeekStartsOn,
} from '../admin/config/sanitize.js';
import { validateAdminIcon } from '../admin/icons.js';
import { validateNavItems } from '../admin/navItems.js';
import { sanitizeAgents } from '../agents/config/sanitize.js';
import { withAggregateRuntime } from '../aggregate/runtime.js';
import { linkAIProviders, sanitizeAI } from '../ai/config/sanitize.js';
import { warnDeprecatedModels } from '../ai/config/warnDeprecatedModels.js';
import { resolveUsageCollection } from '../ai/usage/collection.js';
import { unwrapSessionPayload } from '../auth/operation.js';
import { resolveUserSlug } from '../auth/resolveUserSlug.js';
import { validateSignIn } from '../auth/signIn/validate.js';
import { coreDeployTargetNames } from '../bin/deploy/names.js';
import type { DeployTarget } from '../bin/deploy/types.js';
import { withChangesRuntime } from '../changes/runtime.js';
import { buildChannelGatewayEndpoints } from '../channels/endpoints.js';
import { buildChatEndpoints } from '../chat/endpoints.js';
import { resolveChatCollections } from '../chat/resolveChatCollections.js';
import {
  resolveConnectionsCollections,
  resolveLinkedProviders,
} from '../connections/resolveCollections.js';
import { buildSecretEndpoints } from '../connections/secret.js';
import type { Endpoint } from '../endpoints/types.js';
import { sanitizeAIFields } from '../fields/baseFields/ai/sanitize.js';
import {
  AUTONUMBER_KEYS_SLUG,
  AUTONUMBERS_SLUG,
} from '../fields/baseFields/autonumber/collection.js';
import { resolveAutonumberKeys } from '../fields/baseFields/autonumber/key.js';
import { assertRichTextEditor } from '../fields/config/assertRichTextEditor.js';
import { initFrogBotFromPayload } from '../frogbot.js';
import { seedFrogBotCache } from '../getFrogBot.js';
import { ensureFrogBotInstance } from '../instanceRegistry.js';
import { withJobsRuntime } from '../jobs/runtime.js';
import { defaultWaitpointsCollection, WAITPOINTS_SLUG } from '../jobs/waitpoints/collection.js';
import { databaseKVAdapter } from '../kv/adapters/DatabaseKVAdapter.js';
import { sanitizeMCPServers } from '../mcp/server.js';
import { buildMemoryEndpoints } from '../memory/endpoints.js';
import { sanitizeMemory } from '../memory/sanitize.js';
import { collectPieceInstances } from '../pieces/config/sanitize.js';
import { fromPayloadJobs } from '../seams/config.js';
import { buildSearchManyEndpoint } from '../search/endpoints.js';
import { withSearchRuntime } from '../search/runtime.js';
import { sanitizeSearchIndexes } from '../search/sanitize.js';
import { sanitizeEmbedFrom } from '../search/sanitizeEmbedFrom.js';
import { sanitizeToolList } from '../tools/config/sanitize.js';
import {
  defaultTriggerSubscriptionsCollection,
  TRIGGER_SUBSCRIPTIONS_SLUG,
} from '../triggers/collection.js';
import { buildTriggerEndpoints } from '../triggers/endpoints.js';
import { buildIngressRegistry, requiresAdapterVerification } from '../triggers/registry.js';
import { resolveFilesCollection } from '../uploads/resolveCollections.js';
import { resolveStorageAdapters } from '../uploads/storage.js';
import { sanitizeVM } from '../vm/sanitize.js';
import { assertUploadOptions } from './assertUploadOptions.js';
import { attachFrogBotInstance } from './attachFrogBot.js';
import { toBuildError } from './buildError.js';
import { buildPayloadConfig } from './buildPayloadConfig.js';
import { declareWidgetFields } from './declareWidgetFields.js';
import { finishBuiltConfig } from './finishBuiltConfig.js';
import { resolveJobs } from './resolveJobs.js';
import { rewriteComponentPaths } from './rewriteComponentPaths.js';
import { builtRootValues, configRootValues } from './rootValues.js';
import type {
  AutonumberEntry,
  AutonumberKeyDeclaration,
  AutonumberKeyEntry,
  FrogBotSanitizedConfig,
  SanitizedCollectionMeta,
} from './sanitized.js';
import type { FrogBotConfig, OnInit } from './types.js';
import { getValidationMode, type ValidationMode } from './validationContext.js';
import type { AttachFrogBot, ResolveFrogBot } from './wrapRequest.js';

const RESERVED_PATHS = [
  ['agents', 'the agent API'],
  ['connections', 'the connections API'],
  ['frogbot', 'the FrogBot API'],
  ['jobs', 'the jobs API'],
  ['v1', 'the AI gateway API'],
  ['webhooks', 'the webhooks API'],
] as const;

const RESERVED_COLLECTIONS = [
  ...RESERVED_PATHS,
  [TRIGGER_SUBSCRIPTIONS_SLUG, 'trigger subscriptions'],
  [WAITPOINTS_SLUG, 'durable waits'],
  [AUTONUMBERS_SLUG, 'autonumber counters'],
  [AUTONUMBER_KEYS_SLUG, 'old autonumber keys'],
] as const;

function validateInternalPathReservations(
  config: Pick<FrogBotConfig, 'collections' | 'endpoints'>,
): void {
  for (const [slug, owner] of RESERVED_COLLECTIONS) {
    if (config.collections.some((collection) => collection.slug === slug)) {
      throw new Error(`[frogbot] Collection slug '${slug}' is reserved for ${owner}.`);
    }
  }

  const endpoints = (config as { endpoints?: Endpoint[] | false }).endpoints;

  if (endpoints !== undefined && endpoints !== false && !Array.isArray(endpoints)) {
    throw new Error('[frogbot] `endpoints` must be an array or false.');
  }

  for (const { path } of endpoints || []) {
    for (const [prefix, owner] of RESERVED_PATHS) {
      if (path === `/${prefix}` || path.startsWith(`/${prefix}/`)) {
        throw new Error(`[frogbot] Endpoint path '${path}' is reserved for ${owner}.`);
      }
    }
  }
}

function validateCLICommands(commands: Record<string, unknown> | undefined): void {
  for (const [name, command] of Object.entries(commands ?? {})) {
    if (name !== name.toLowerCase()) {
      throw new Error(`[frogbot] cli command "${name}" must be lowercase`);
    }

    if (typeof command !== 'function') {
      throw new Error(`[frogbot] cli command "${name}" must be a function`);
    }
  }
}

function validateDeployTargets(targets: Record<string, unknown> | undefined): void {
  for (const [name, target] of Object.entries(targets ?? {})) {
    if (!/^[a-z][a-z0-9-]*$/.test(name)) {
      throw new Error(
        `[frogbot] cli deploy target "${name}" must be lowercase letters, digits and dashes`,
      );
    }

    if ((coreDeployTargetNames as readonly string[]).includes(name)) {
      throw new Error(`[frogbot] cli deploy target "${name}" is a core target's name`);
    }

    const { describe, preflight, run } = (target ?? {}) as Partial<DeployTarget>;

    if (
      typeof describe !== 'string' ||
      typeof preflight !== 'function' ||
      typeof run !== 'function'
    ) {
      throw new Error(
        `[frogbot] cli deploy target "${name}" must have \`describe\`, \`preflight\` and \`run\``,
      );
    }
  }
}

function normalizeOnInit(onInit: OnInit | OnInit[] | undefined): OnInit | undefined {
  if (!Array.isArray(onInit)) return onInit;
  if (onInit.length === 0) return undefined;

  return async (frogbot) => {
    for (const callback of onInit) await callback(frogbot);
  };
}

export function sanitize(
  config: FrogBotConfig,
  { mode = getValidationMode() }: { mode?: ValidationMode } = {},
): FrogBotSanitizedConfig {
  assertRichTextEditor(config);
  assertUploadOptions(config);

  if (config.admin?.livePreview && 'globals' in config.admin.livePreview) {
    throw new Error(
      '[frogbot] `admin.livePreview.globals` is not a FrogBot concept. Use `collections` instead.',
    );
  }

  for (const collection of config.collections) {
    validateSignIn(collection);
    validateAdminIcon(collection.admin?.icon);
  }

  validateNavItems(config.admin?.components?.navItems);

  validateAppIcon(config.admin?.meta?.appIcon);
  validateFaviconUrl(config.admin?.chat?.faviconUrl);
  validateWeekStartsOn(config.admin?.weekStartsOn);

  validateInternalPathReservations(config);
  validateCLICommands(config.cli?.commands);
  validateDeployTargets(config.cli?.deployTargets);
  const settings = sanitizeSettings(config.settings);

  const resolveFrogBot: ResolveFrogBot = (payload) =>
    ensureFrogBotInstance(payload, () => initFrogBotFromPayload(payload, sanitizedConfig));

  const startFrogBot = async (payload: Payload) => {
    const frogbot = await ensureFrogBotInstance(
      payload,
      () => initFrogBotFromPayload(payload, sanitizedConfig),
      sanitizedConfig,
    );

    seedFrogBotCache(frogbot, sanitizedConfig);

    return frogbot;
  };

  const attachFrogBot: AttachFrogBot = async (req) => {
    req.payload = unwrapSessionPayload(req.payload);

    return attachFrogBotInstance(req, await startFrogBot(req.payload));
  };

  const linkedProviders = resolveLinkedProviders(config);

  if (Object.keys(linkedProviders).length > 0) {
    config = { ...config, ai: linkAIProviders(config.ai, linkedProviders) };
  }

  const sanitizedAI = config.ai ? sanitizeAI(config.ai, mode, linkedProviders) : undefined;

  sanitizeAIFields({
    ai: config.ai,
    blocks: config.blocks,
    collections: config.collections,
    mode,
  });

  sanitizeEmbedFrom({
    ai: config.ai,
    blocks: config.blocks,
    collections: config.collections,
    mode,
  });

  if (config.tools !== undefined && !Array.isArray(config.tools)) {
    throw new Error('[frogbot] Root tools must be an array when configured.');
  }

  const rootTools = sanitizeToolList(config.tools ?? [], 'Root');
  const rootMCP = sanitizeMCPServers(config.tools ?? [], 'Root');
  const agents = sanitizeAgents({ ...config, ai: sanitizedAI, mode, rootTools, rootMCP });

  warnDeprecatedModels({ ai: sanitizedAI, agents: config.agents });

  const triggers = buildIngressRegistry({ agents });
  const hasChannelAdapters = Object.values(triggers).some(
    (entry) => entry.channelAgentSlug || requiresAdapterVerification(entry),
  );

  const kv = config.kv ?? databaseKVAdapter();
  const jobs = resolveJobs({ config, agents, triggers, kv });

  const memoryCollection = config.memory
    ? sanitizeMemory({ ...config, memory: config.memory, settings })
    : undefined;

  const vmCollection = config.vm ? sanitizeVM({ ...config, vm: config.vm }) : undefined;

  const chatResult = resolveChatCollections({ ...config, agents });
  const { collections: usageCollections, slug: usageSlug } = resolveUsageCollection(
    { ...config, agents, collections: chatResult.collections },
    chatResult.chat.enabled ? chatResult.chat.chatsSlug : undefined,
  );

  const connectionsResult = resolveConnectionsCollections({
    ...config,
    agents,
    collections: usageCollections,
  });

  const pieces = collectPieceInstances({
    config,
    agents,
    rootTools,
    triggers,
    connections: connectionsResult.connections,
  });

  const { collections: resolvedCollections, files } = resolveFilesCollection({
    blocks: config.blocks,
    collections: [
      ...connectionsResult.collections,
      ...(Object.keys(triggers).length ? [defaultTriggerSubscriptionsCollection()] : []),
      defaultWaitpointsCollection(),
      ...(memoryCollection ? [memoryCollection] : []),
      ...(vmCollection ? [vmCollection] : []),
    ],
  });

  config = { ...config, collections: resolvedCollections };

  const storage = resolveStorageAdapters({
    adapters: config.storage ?? [],
    builtInSlugs: [
      ...(files ? [files.slug] : []),
      ...(chatResult.chat.enabled ? [chatResult.chat.assetsSlug] : []),
    ],
  });

  const collections = config.collections;

  const connections = connectionsResult.connections;
  if (connections.enabled) {
    if (settings.some(({ path }) => path === 'connections' || path.startsWith('connections/'))) {
      throw new Error("[frogbot] Settings path 'connections' is reserved for linked accounts.");
    }

    settings.push({
      path: 'connections',
      label: 'Linked accounts',
      Component: '@frogbotai/ui/admin/rsc#ConnectionsView',
    });
  }

  const connectionCollection = collections.find(({ slug }) => slug === connections.slug);
  if (connectionCollection) {
    connectionCollection.endpoints = [
      ...(connectionCollection.endpoints || []),
      ...buildSecretEndpoints({
        connections,
        userSlug: resolveUserSlug(config),
      }),
    ];
  }

  const chat = chatResult.chat;
  const payloadCollections = chat.enabled
    ? collections.map((collection) =>
        collection.slug === chat.chatsSlug ? { ...collection, chat: true as const } : collection,
      )
    : collections;

  const localizeStatus = Boolean(config.localization);

  const collectionsMeta: SanitizedCollectionMeta[] = collections.map((c) => {
    const search = sanitizeSearchIndexes(c, { localizeStatus });

    return {
      slug: c.slug,
      auth: c.auth !== undefined && c.auth !== false,
      ...(c.hooks?.beforeSignIn?.length ? { beforeSignIn: c.hooks.beforeSignIn } : {}),
      ...(search ? { search } : {}),
    };
  });

  const searchCollections = collectionsMeta.flatMap(({ slug, search }) =>
    search ? [{ slug, search }] : [],
  );

  const autonumbers: AutonumberEntry[] = [];
  const autonumberKeyDeclarations: AutonumberKeyDeclaration[] = [];
  const autonumberKeys: AutonumberKeyEntry[] = [];

  const payloadConfig = buildPayloadConfig({
    chatEnabled: chat.enabled,
    config: {
      ...config,
      agents,
      collections: payloadCollections,
      jobs: fromPayloadJobs(jobs),
      kv,
      settings,
    },
    onInit: async (payload) => {
      await startFrogBot(payload);
    },
    internalEndpoints: [
      ...(chat.enabled ? buildChatEndpoints() : []),
      ...(Object.keys(triggers).length ? buildTriggerEndpoints() : []),
      ...(hasChannelAdapters ? buildChannelGatewayEndpoints() : []),
      ...(searchCollections.length ? [buildSearchManyEndpoint()] : []),
      ...(config.memory ? buildMemoryEndpoints() : []),
    ],
    attachFrogBot,
    resolveFrogBot,
    searchCollections,
    autonumbers,
    autonumberKeys: autonumberKeyDeclarations,
    storage,
  });

  payloadConfig.db = withAggregateRuntime({
    adapter: withSearchRuntime({
      adapter: withChangesRuntime({ adapter: withJobsRuntime({ adapter: payloadConfig.db }) }),
      collections: searchCollections,
      search: config.db.search,
    }),
    aggregate: config.db.aggregate,
  });

  const payloadSanitizedPromise = payloadBuildConfig(payloadConfig)
    .then((built) => {
      finishBuiltConfig(built, attachFrogBot);

      autonumberKeys.push(
        ...resolveAutonumberKeys({
          autonumbers,
          collections: built.collections,
          declarations: autonumberKeyDeclarations,
        }),
      );

      Object.assign(sanitizedConfig, builtRootValues(built));

      return rewriteComponentPaths(declareWidgetFields(built));
    })
    .catch((error: unknown) => {
      throw toBuildError(error);
    });

  const sanitizedConfig: FrogBotSanitizedConfig = {
    admin: {
      importMap: {
        autoGenerate: config.admin?.importMap?.autoGenerate !== false,
      },
      user: config.admin?.user ?? collectionsMeta.find(({ auth }) => auth)?.slug ?? 'users',
    },
    collections: collectionsMeta,
    secret: config.secret,
    onInit: normalizeOnInit(config.onInit),
    ai: sanitizedAI && { ...sanitizedAI, usage: { slug: usageSlug } },
    agents,
    chat,
    cli: { commands: config.cli?.commands ?? {}, deployTargets: config.cli?.deployTargets ?? {} },
    connections,
    files,
    ...(config.memory ? { memory: config.memory } : {}),
    ...(config.vm ? { vm: config.vm } : {}),
    pieces,
    settings,
    typescript: { autoGenerate: config.typescript?.autoGenerate !== false },
    custom: config.custom ?? {},
    ...configRootValues(config),
    _internal: {
      payloadConfig: payloadSanitizedPromise,
      noEmail: !config.email,
      triggers,
      autonumbers,
      autonumberKeys,
    },
  };

  return sanitizedConfig;
}
