import type {
  AuthStrategy as PayloadAuthStrategy,
  AuthStrategyResult as PayloadAuthStrategyResult,
  CollectionConfig as PayloadCollectionConfig,
  Config as PayloadConfig,
  DocumentTabCondition as PayloadDocumentTabCondition,
  Endpoint as PayloadEndpoint,
  JobsConfig as PayloadJobsConfig,
  LivePreviewConfig as PayloadLivePreviewConfig,
  Payload,
  PayloadHandler,
  PayloadRequest,
  UploadConfig as PayloadUploadConfig,
} from 'payload';

import type { DocumentTabCondition } from '../admin/componentProps.js';
import { executeAuthStrategy } from '../auth/executeAuthStrategy.js';
import { unwrapSessionPayload } from '../auth/operation.js';
import type { AuthEmail, AuthStrategy } from '../auth/types.js';
import type { CollectionAdminConfig } from '../collections/config/types.js';
import type { Endpoint, Handler } from '../endpoints/types.js';
import { problemAfterError } from '../errors/afterError.js';
import { wrapRequestFunction } from '../fields/config/wrapRequestFunctions.js';
import type { FrogBot } from '../frogbot.js';
import { seedFrogBotCache } from '../getFrogBot.js';
import { assertNotStopping, isStopping } from '../jobs/stop.js';
import type { FrogBotRequest } from '../types/request.js';
import type { UploadHandler } from '../uploads/types.js';
import { attachFrogBotInstance, attachRegisteredFrogBot } from './attachFrogBot.js';
import type { FrogBotConfig, GeneratePreviewURL, LivePreviewConfig } from './types.js';

export type AttachFrogBot = (req: PayloadRequest) => Promise<FrogBotRequest>;

export type ResolveFrogBot = (payload: Payload) => Promise<FrogBot>;

export function wrapAuthStrategies({
  collection,
  strategies,
  resolveFrogBot,
}: {
  collection: string;
  strategies: AuthStrategy[];
  resolveFrogBot: ResolveFrogBot;
}): PayloadAuthStrategy[] {
  return strategies.map((strategy) => ({
    name: strategy.name,
    authenticate: async ({ payload, canSetHeaders, headers, isGraphQL, req, strategyName }) => {
      const frogbot = await resolveFrogBot(unwrapSessionPayload(payload));

      seedFrogBotCache(frogbot, frogbot.config);

      const frogbotReq = req ? attachFrogBotInstance(req, frogbot) : undefined;

      return executeAuthStrategy({
        collection,
        strategy,
        canSetHeaders,
        frogbot,
        headers,
        isGraphQL,
        req: frogbotReq,
        strategyName,
      }) as Promise<PayloadAuthStrategyResult>;
    },
  }));
}

export async function bootstrapFrogBot(
  args: { req: PayloadRequest },
  attachFrogBot: AttachFrogBot,
): Promise<void> {
  if (!args.req.payload) return;

  await attachFrogBot(args.req);
}

function wrapEndpointHandler(handler: Handler, attachFrogBot: AttachFrogBot): PayloadHandler {
  return async (req) => handler(await attachFrogBot(req));
}

export function wrapRootHooks(
  hooks: FrogBotConfig['hooks'],
  attachFrogBot: AttachFrogBot,
): PayloadConfig['hooks'] {
  return {
    afterError: [
      problemAfterError,
      ...(hooks?.afterError ?? []).map(
        (hook): NonNullable<NonNullable<PayloadConfig['hooks']>['afterError']>[number] =>
          async (args) =>
            hook({ ...args, req: await attachFrogBot(args.req) }),
      ),
    ],
  };
}

export function wrapLivePreview(
  livePreview: LivePreviewConfig | undefined,
  attachFrogBot: AttachFrogBot,
): PayloadLivePreviewConfig | undefined {
  if (!livePreview || typeof livePreview.url !== 'function') {
    return livePreview as PayloadLivePreviewConfig | undefined;
  }

  const { url } = livePreview;

  return {
    ...livePreview,
    url: async ({ collectionConfig, data, locale, req }) =>
      url({ collectionConfig, data, locale, req: await attachFrogBot(req) }),
  };
}

type PayloadPreview = NonNullable<NonNullable<PayloadCollectionConfig['admin']>['preview']>;

export function wrapPreview(
  preview: GeneratePreviewURL,
  attachFrogBot: AttachFrogBot,
): PayloadPreview {
  return async (doc, options) =>
    preview(doc, { ...options, req: await attachFrogBot(options.req) });
}

type PayloadFormatDocURL = NonNullable<
  NonNullable<PayloadCollectionConfig['admin']>['formatDocURL']
>;

export function wrapFormatDocURL(
  formatDocURL: NonNullable<CollectionAdminConfig['formatDocURL']>,
): PayloadFormatDocURL {
  return (args) => formatDocURL({ ...args, req: attachRegisteredFrogBot(args.req) });
}

export function wrapTabCondition(condition: DocumentTabCondition): PayloadDocumentTabCondition {
  return (args) => condition({ ...args, req: attachRegisteredFrogBot(args.req) });
}

type PayloadUploadHandler = NonNullable<PayloadUploadConfig['handlers']>[number];

export function wrapUploadHandlers(
  handlers: UploadHandler[],
  attachFrogBot: AttachFrogBot,
): PayloadUploadHandler[] {
  return handlers.map(
    (handler) =>
      (async (req, args) => handler(await attachFrogBot(req), args)) as PayloadUploadHandler,
  );
}

type AuthEmailTemplate = NonNullable<AuthEmail['generateEmailHTML']>;

type PayloadAuthEmailTemplate = (args?: {
  req?: PayloadRequest;
  token?: string;
  user?: unknown;
}) => Promise<string>;

function wrapAuthEmailTemplate(
  template: AuthEmailTemplate,
  attachFrogBot: AttachFrogBot,
): PayloadAuthEmailTemplate {
  return async (args) => {
    if (!args?.req || args.token === undefined) {
      throw new Error('[frogbot] Auth email templates are called with the request and token.');
    }

    return template({ req: await attachFrogBot(args.req), token: args.token, user: args.user });
  };
}

export function wrapAuthEmail<TEmail extends AuthEmail>(
  email: TEmail,
  attachFrogBot: AttachFrogBot,
): Omit<TEmail, keyof AuthEmail> & {
  generateEmailHTML?: PayloadAuthEmailTemplate;
  generateEmailSubject?: PayloadAuthEmailTemplate;
} {
  const { generateEmailHTML, generateEmailSubject, ...rest } = email;

  return {
    ...rest,
    ...(generateEmailHTML
      ? { generateEmailHTML: wrapAuthEmailTemplate(generateEmailHTML, attachFrogBot) }
      : {}),
    ...(generateEmailSubject
      ? { generateEmailSubject: wrapAuthEmailTemplate(generateEmailSubject, attachFrogBot) }
      : {}),
  };
}

export function wrapLocalization(
  localization: FrogBotConfig['localization'],
  attachFrogBot: AttachFrogBot,
): PayloadConfig['localization'] {
  if (!localization || typeof localization.filterAvailableLocales !== 'function') {
    return localization as PayloadConfig['localization'];
  }

  const { filterAvailableLocales } = localization;

  return {
    ...localization,
    filterAvailableLocales: async (args) =>
      filterAvailableLocales({ ...args, req: await attachFrogBot(args.req) }),
  };
}

export function wrapEndpointList(
  endpoints: Endpoint[],
  attachFrogBot: AttachFrogBot,
): PayloadEndpoint[] {
  return endpoints.map((e) => ({
    ...e,
    handler: wrapEndpointHandler(e.handler, attachFrogBot),
  }));
}

type PayloadTaskCallback = NonNullable<
  NonNullable<PayloadJobsConfig['tasks']>[number]['onSuccess']
>;

type JobEntry = { retries?: unknown; schedule?: { hooks?: Record<string, unknown> }[] };

function wrapJobEntry<T extends JobEntry>(entry: T): T {
  const { retries, schedule } = entry;

  return {
    ...entry,
    ...(retries && typeof retries === 'object' && 'shouldRestore' in retries
      ? { retries: { ...retries, shouldRestore: wrapRequestFunction(retries.shouldRestore) } }
      : {}),
    ...(schedule
      ? {
          schedule: schedule.map((item) =>
            item.hooks
              ? {
                  ...item,
                  hooks: Object.fromEntries(
                    Object.entries(item.hooks).map(([name, hook]) => [
                      name,
                      wrapRequestFunction(hook),
                    ]),
                  ),
                }
              : item,
          ),
        }
      : {}),
  };
}

export function wrapJobs(jobs: PayloadJobsConfig, attachFrogBot: AttachFrogBot): PayloadJobsConfig {
  const withFrogBot = async (req: PayloadRequest) => {
    await attachFrogBot(req);

    return req;
  };

  const wrapCallback = (callback: PayloadTaskCallback): PayloadTaskCallback => {
    return async (args) => {
      if (isStopping(args.req.payload)) return;

      return callback({ ...args, req: await withFrogBot(args.req) });
    };
  };

  const { access, processingOrder } = jobs;

  return {
    ...jobs,
    ...(access
      ? {
          access: Object.fromEntries(
            Object.entries(access).map(([name, fn]) => [name, wrapRequestFunction(fn)]),
          ),
        }
      : {}),
    ...(typeof processingOrder === 'function'
      ? { processingOrder: wrapRequestFunction(processingOrder) as typeof processingOrder }
      : {}),
    tasks: jobs.tasks?.map((task) => {
      const { handler, onFail, onSuccess } = wrapJobEntry(task);

      return {
        ...wrapJobEntry(task),
        ...(typeof handler === 'function'
          ? {
              handler: async (args: Parameters<typeof handler>[0]) => {
                assertNotStopping({ payload: args.req.payload, job: args.job });

                return handler({ ...args, req: await withFrogBot(args.req) });
              },
            }
          : {}),
        ...(onFail ? { onFail: wrapCallback(onFail) } : {}),
        ...(onSuccess ? { onSuccess: wrapCallback(onSuccess) } : {}),
      };
    }),
    workflows: jobs.workflows?.map((source) => {
      const workflow = wrapJobEntry(source);
      const { handler } = workflow;

      return typeof handler === 'function'
        ? {
            ...workflow,
            handler: async (args: Parameters<typeof handler>[0]) => {
              assertNotStopping({ payload: args.req.payload, job: args.job });

              return handler({ ...args, req: await withFrogBot(args.req) });
            },
          }
        : workflow;
    }),
  };
}

function wrapEach<T extends object>(functions: T | undefined): T | undefined {
  if (!functions) return functions;

  return Object.fromEntries(
    Object.entries(functions).map(([name, fn]) => [name, wrapRequestFunction(fn)]),
  ) as T;
}

/** Wraps the root `baseAccess`, `llmInstructions.access` and `queryPresets.access` functions. */
export function wrapRootAccess(config: PayloadConfig): void {
  if (config.baseAccess?.collections) {
    config.baseAccess = {
      ...config.baseAccess,
      collections: wrapEach(config.baseAccess.collections),
    };
  }

  if (config.llmInstructions && config.llmInstructions.access) {
    config.llmInstructions = {
      ...config.llmInstructions,
      access: wrapRequestFunction(
        config.llmInstructions.access,
      ) as typeof config.llmInstructions.access,
    };
  }

  if (config.queryPresets) {
    config.queryPresets = {
      ...config.queryPresets,
      access: wrapEach(config.queryPresets.access) ?? {},
    };
  }
}
