import { getTranslation } from '@payloadcms/translations';

import { createDefaultRequest } from '../getFrogBot.js';
import type { AnyTool, ToolAnnotations, ToolCtx } from '../tools/types.js';
import type { FrogBotRequest } from '../types/request.js';
import { defineCustomApiCall } from './customApiCall.js';
import { runPieceTool } from './files.js';
import { isPieceSignIn, validateOAuthRecipe } from './oauth.js';
import { validateProvider } from './provider.js';
import {
  type DefinedPiece,
  type OAuthApp,
  type PieceAction,
  type PieceActionDefinition,
  pieceCapabilities,
  type PieceDefinition,
  type PieceFactory,
  type PieceFactoryOptions,
  type PieceHelpers,
  type PieceInstance,
} from './types.js';

const actionMetadata = Symbol('pieceAction');
const instanceMetadata = Symbol('pieceInstance');
const definitions = new WeakMap<object, PieceDefinition>();
const triggerInstances = new WeakMap<object, PieceInstance>();
const toolInstances = new WeakMap<object, PieceInstance>();
const reserved = new Set([
  'admin',
  'auth',
  'channel',
  'client',
  'email',
  'label',
  'oauth',
  'piece',
  'provider',
  'slug',
  'triggers',
  'webhook',
]);

const methodSlug = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

type ActionMetadata = {
  definition: PieceActionDefinition;
  tool: AnyTool;
};

type AppClient = (args: { req: FrogBotRequest }) => Promise<unknown>;

type InstanceMetadata = {
  actions: AnyTool[];
  appClient: AppClient;
  definition: PieceDefinition;
  options: object;
  auth: unknown;
  scopes: string[];
};

type LiteralSlugEntries<TEntries, TMessage extends string> = {
  [TKey in keyof TEntries]: TEntries[TKey] extends { slug: infer TSlug }
    ? string extends TSlug
      ? { slug: TMessage }
      : TEntries[TKey]
    : TEntries[TKey];
};

type LiteralSlugs<T extends PieceDefinition> = PieceDefinition extends T
  ? unknown
  : {
      actions: LiteralSlugEntries<
        T['actions'],
        'Action slug must be a string literal. Wrap the action in defineAction().'
      >;
    } & (T extends { triggers: infer TTriggers }
      ? {
          triggers: LiteralSlugEntries<
            TTriggers,
            'Trigger slug must be a string literal. Wrap the trigger in defineAppTrigger(), definePollingTrigger(), or defineWebhookTrigger().'
          >;
        }
      : unknown);

export function isPieceAction(value: unknown): value is PieceAction {
  return typeof value === 'function' && actionMetadata in value;
}

export function isPieceInstance(value: unknown): value is PieceInstance {
  return Boolean(value && typeof value === 'object' && instanceMetadata in value);
}

export function pieceActionTool(value: unknown): AnyTool | undefined {
  if (!isPieceAction(value)) return undefined;
  const metadata: ActionMetadata = Reflect.get(value, actionMetadata);

  return metadata.tool;
}

export function pieceActionDefinition(value: unknown): ActionMetadata['definition'] | undefined {
  if (!isPieceAction(value)) return undefined;
  const metadata: ActionMetadata = Reflect.get(value, actionMetadata);

  return metadata.definition;
}

export function pieceInstanceTools(value: unknown): AnyTool[] | undefined {
  if (!isPieceInstance(value)) return undefined;
  const metadata: InstanceMetadata = Reflect.get(value, instanceMetadata);

  return [...metadata.actions];
}

export function pieceFactoryDefinition(factory: object): PieceDefinition {
  const definition = definitions.get(factory);
  if (!definition) throw new Error('[frogbot] Expected a factory returned by definePiece.');

  return definition;
}

export function pieceInstanceDefinition(instance: PieceInstance): PieceDefinition {
  return pieceInstanceRuntime(instance).definition;
}

export function pieceTriggerInstance(reference: unknown): PieceInstance | undefined {
  if (!reference || typeof reference !== 'object') return undefined;

  return triggerInstances.get(reference);
}

export function pieceToolInstance(tool: AnyTool): PieceInstance | undefined {
  return tool.execute ? toolInstances.get(tool.execute) : undefined;
}

export function pieceInstanceRuntime(instance: PieceInstance): {
  /** Builds the client from the factory credential, for app-owned work such as email and channels. */
  appClient: AppClient;
  client: PieceInstance['client'];
  definition: PieceDefinition;
  options: object;
  auth: unknown;
  scopes: string[];
} {
  if (!isPieceInstance(instance)) {
    throw new Error('[frogbot] Expected a piece instance returned by definePiece.');
  }

  const metadata: InstanceMetadata = Reflect.get(instance, instanceMetadata);

  return {
    appClient: metadata.appClient,
    client: instance.client,
    definition: metadata.definition,
    options: metadata.options,
    auth: metadata.auth,
    scopes: [...metadata.scopes],
  };
}

function resolveScopes(definition: PieceDefinition, configured: unknown): string[] {
  const { catalog, defaults, required = [] } = definition.oauth!.scopes;
  const names: unknown =
    typeof configured === 'function'
      ? (configured as (args: { defaultScopes: string[] }) => unknown)({
          defaultScopes: [...defaults],
        })
      : (configured ?? defaults);

  if (!Array.isArray(names)) {
    throw new Error(
      `[frogbot] Piece '${definition.slug}' scopes must be an array or a function returning one.`,
    );
  }

  for (const name of names) {
    if (typeof name !== 'string' || !Object.hasOwn(catalog, name)) {
      throw new Error(
        `[frogbot] Piece '${definition.slug}' scope '${String(name)}' is not in its catalog.`,
      );
    }
  }

  return [...new Set([...required, ...names].map((name) => catalog[name]))];
}

function sentenceCase(slug: string): string {
  const sentence = slug
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((word) => (word === word.toUpperCase() ? word : word.toLowerCase()))
    .join(' ');

  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

export function createPieceHelpers<
  TClient = undefined,
  TOptions = Record<string, never>,
>(): PieceHelpers<TClient, TOptions> {
  const define = <T>(definition: T) => definition;

  return {
    defineAction: define,
    defineAppTrigger: define,
    defineCustomApiCall,
    definePollingTrigger: define,
    defineWebhookTrigger: define,
  };
}

export function definePiece<const T extends PieceDefinition>(
  definition: T & LiteralSlugs<T>,
): PieceFactory<T> {
  if (
    !definition.slug.trim() ||
    definition.slug !== definition.slug.trim() ||
    encodeURIComponent(definition.slug) !== definition.slug
  ) {
    throw new Error(`[frogbot] Piece slug '${definition.slug}' is not URL-safe.`);
  }

  const actionSlugs = new Set<string>();

  for (const action of definition.actions) {
    if (!methodSlug.test(action.slug)) {
      throw new Error(
        `[frogbot] Piece '${definition.slug}' action slug '${action.slug}' is not a valid method name.`,
      );
    }

    if (reserved.has(action.slug)) {
      throw new Error(
        `[frogbot] Piece '${definition.slug}' action slug '${action.slug}' is reserved.`,
      );
    }

    if (actionSlugs.has(action.slug)) {
      throw new Error(
        `[frogbot] Piece '${definition.slug}' declares duplicate action '${action.slug}'.`,
      );
    }

    actionSlugs.add(action.slug);
  }

  const triggerSlugs = new Set<string>();

  for (const trigger of definition.triggers ?? []) {
    if (!methodSlug.test(trigger.slug)) {
      throw new Error(
        `[frogbot] Piece '${definition.slug}' trigger slug '${trigger.slug}' is not a valid method name.`,
      );
    }

    if (reserved.has(trigger.slug) || actionSlugs.has(trigger.slug)) {
      throw new Error(
        `[frogbot] Piece '${definition.slug}' trigger slug '${trigger.slug}' is reserved.`,
      );
    }

    if (triggerSlugs.has(trigger.slug)) {
      throw new Error(
        `[frogbot] Piece '${definition.slug}' declares duplicate trigger '${trigger.slug}'.`,
      );
    }

    triggerSlugs.add(trigger.slug);
    if (trigger.type === 'app' && !trigger.event) {
      throw new Error(
        `[frogbot] Piece '${definition.slug}' app trigger '${trigger.slug}' requires an event.`,
      );
    }

    if (trigger.type === 'webhook' && (!trigger.onEnable || !trigger.onDisable)) {
      throw new Error(
        `[frogbot] Piece '${definition.slug}' webhook trigger '${trigger.slug}' requires onEnable and onDisable.`,
      );
    }
  }

  if (definition.auth && !definition.client) {
    throw new Error(`[frogbot] Piece '${definition.slug}' declares auth but no client.`);
  }

  validateOAuthRecipe(definition);
  validateProvider(definition);

  function factory<const TConfig extends PieceFactoryOptions<T>>(
    ...args: object extends PieceFactoryOptions<T> ? [config?: TConfig] : [config: TConfig]
  ): DefinedPiece<T, TConfig>;
  function factory(config: Record<string, unknown> = {}): Record<string | symbol, unknown> {
    if ((config.oauth || config.scopes !== undefined) && !definition.oauth) {
      throw new Error(`[frogbot] Piece '${definition.slug}' does not declare OAuth.`);
    }

    if (config.oauth && isPieceSignIn(definition.oauth)) {
      throw new Error(
        `[frogbot] Piece '${definition.slug}' runs its own sign-in and takes no OAuth app.`,
      );
    }

    const {
      slug = definition.slug,
      auth: configuredAuth,
      oauth,
      scopes: configuredScopes,
      ...rawOptions
    } = config;

    if (
      typeof slug !== 'string' ||
      !slug.trim() ||
      slug !== slug.trim() ||
      encodeURIComponent(slug) !== slug
    ) {
      throw new Error(`[frogbot] Piece instance slug '${String(slug)}' is not URL-safe.`);
    }

    if (
      oauth &&
      (typeof oauth !== 'object' ||
        typeof (oauth as OAuthApp).clientId !== 'string' ||
        !(oauth as OAuthApp).clientId.trim() ||
        typeof (oauth as OAuthApp).clientSecret !== 'string' ||
        !(oauth as OAuthApp).clientSecret.trim())
    ) {
      throw new Error(
        `[frogbot] Piece '${definition.slug}' OAuth app requires clientId and clientSecret.`,
      );
    }

    if (oauth && Object.hasOwn(oauth, 'scopes')) {
      throw new Error(
        `[frogbot] Piece '${definition.slug}' OAuth app does not take scopes. Use the factory's scopes option.`,
      );
    }

    if (definition.provider && configuredAuth !== undefined) {
      throw new Error(
        `[frogbot] Piece '${definition.slug}' takes no auth. Set the app key in ai.providers.${definition.provider.name}.`,
      );
    }

    const scopes = definition.oauth ? resolveScopes(definition, configuredScopes) : [];

    const auth =
      definition.auth && configuredAuth !== undefined
        ? definition.auth.parse(configuredAuth)
        : undefined;

    const options = definition.options ? definition.options.parse(rawOptions) : {};
    const clients = new WeakMap<object, WeakMap<object, Promise<unknown>>>();
    const factoryKey = {};

    const request = (req?: FrogBotRequest) => (req ? Promise.resolve(req) : createDefaultRequest());
    const build = (runtime: object, credential: { auth: unknown; key: object }) => {
      if (!definition.client) return Promise.resolve(undefined);
      let runtimeClients = clients.get(runtime);
      if (!runtimeClients) {
        runtimeClients = new WeakMap();
        clients.set(runtime, runtimeClients);
      }

      let pending = runtimeClients.get(credential.key);
      if (!pending) {
        pending = Promise.resolve(
          definition.auth
            ? definition.client({ auth: credential.auth, options })
            : definition.client({ auth: undefined, options }),
        );

        runtimeClients.set(credential.key, pending);
        void pending.catch(() => runtimeClients?.delete(credential.key));
      }

      return pending;
    };

    const client = async ({
      req,
      connection,
      as,
    }: { req?: FrogBotRequest; connection?: number | string; as?: string } = {}) => {
      const resolvedReq = await request(req);
      const credential =
        definition.auth || as !== undefined
          ? await resolvedReq.frogbot.connections.resolvePieceCredential({
              piece: instance as PieceInstance,
              req: resolvedReq,
              ...(connection === undefined ? {} : { connection }),
              ...(as === undefined ? {} : { as }),
            })
          : { auth: undefined, key: factoryKey };

      return build(resolvedReq.frogbot, credential);
    };

    const appClient: AppClient = ({ req }) =>
      build(req.frogbot, { auth, key: definition.auth ? instance : factoryKey });

    const triggers = Object.freeze(
      Object.fromEntries(
        (definition.triggers ?? []).map((trigger) => [trigger.slug, Object.freeze({ ...trigger })]),
      ),
    );

    const instance: Record<string | symbol, unknown> = {
      slug,
      piece: definition.slug,
      ...(oauth ? { oauth } : {}),
      triggers,
      client,
    };

    const tools: AnyTool[] = [];

    for (const action of definition.actions) {
      const invoke = async ({
        input,
        req,
        connection,
        overrideAccess = false,
        as,
        ctx,
      }: {
        input: unknown;
        req?: FrogBotRequest;
        connection?: number | string;
        overrideAccess?: boolean;
        as?: string;
        ctx?: ToolCtx;
      }) => {
        const run = async () => {
          const resolvedReq = await request(req ?? ctx?.req);
          const parsedInput = action.input.parse(input);
          const result = await action.run({
            input: parsedInput,
            client: await client({ req: resolvedReq, connection, as }),
            options,
            req: resolvedReq,
            overrideAccess,
          });

          return action.output ? action.output.parse(result) : result;
        };

        return ctx ? runPieceTool(ctx, run) : run();
      };

      const tool: AnyTool = {
        slug: `${slug}_${action.slug}`,
        label: ({ i18n }) =>
          `${definition.label}: ${action.label ? getTranslation(action.label, i18n) : sentenceCase(action.slug)}`,
        ...(action.summary === undefined ? {} : { summary: action.summary }),
        description: action.description,
        inputSchema: action.input,
        execute: (input, context) =>
          invoke({ input, req: context.req, overrideAccess: context.overrideAccess, ctx: context }),
        ...(action.approval === undefined ? {} : { approval: action.approval }),
        ...(action.component === undefined ? {} : { component: action.component }),
        ...(action.modelOutput === undefined ? {} : { modelOutput: action.modelOutput }),
        ...actionAnnotations(action),
      };

      for (const [key, value] of Object.entries(tool)) {
        Object.defineProperty(invoke, key, { value, enumerable: true });
      }

      Object.defineProperty(invoke, actionMetadata, { value: { definition: action, tool } });
      Object.defineProperty(instance, action.slug, { value: invoke, enumerable: true });
      tools.push(tool);
      toolInstances.set(tool.execute, instance as PieceInstance);
    }

    Object.defineProperty(instance, instanceMetadata, {
      value: { actions: tools, appClient, definition, options, auth, scopes },
    });

    Object.defineProperty(instance, pieceCapabilities, {
      value: {
        webhook: definition.webhook,
        email: definition.email,
        channel: definition.channel,
        oauth: definition.oauth,
        provider: definition.provider,
        factoryOAuth: Boolean(oauth),
        pieceOAuth: isPieceSignIn(definition.oauth),
        signIn: Boolean(oauth && definition.oauth?.account),
        staticAuth: Boolean(definition.auth),
      },
    });

    for (const reference of Object.values(triggers)) {
      triggerInstances.set(reference, instance as PieceInstance);
    }

    return instance;
  }

  definitions.set(factory, definition);

  return factory;
}

function actionAnnotations({ annotations, idempotent }: PieceActionDefinition): {
  annotations?: ToolAnnotations;
} {
  const merged: ToolAnnotations = {
    ...(idempotent === undefined ? {} : { idempotentHint: idempotent }),
    ...Object.fromEntries(
      Object.entries(annotations ?? {}).filter(([, value]) => value !== undefined),
    ),
  };

  return Object.keys(merged).length === 0 ? {} : { annotations: merged };
}
