import type {
  CollectionAfterErrorHook as PayloadCollectionAfterErrorHook,
  CollectionConfig as PayloadCollectionConfig,
  PayloadRequest,
} from 'payload';

import { collectionIconComponent, validateAdminIcon } from '../../admin/icons.js';
import type { CollectionView } from '../../admin/views/types.js';
import { buildAggregateEndpoints } from '../../aggregate/endpoints.js';
import { sessionAgeHooks, validateMaxSessionAge } from '../../auth/sessionAge.js';
import { buildSignInEndpoints } from '../../auth/signIn/endpoints.js';
import { buildSignInStrategy } from '../../auth/signIn/strategy.js';
import {
  assertSignInCollection,
  enablesSignIn,
  validateSignIn,
} from '../../auth/signIn/validate.js';
import type { AuthConfig } from '../../auth/types.js';
import { compileCollectionViews, hasBoardView } from '../../config/collectionViews.js';
import {
  type AttachFrogBot,
  bootstrapFrogBot,
  type ResolveFrogBot,
  wrapAuthEmail,
  wrapAuthStrategies,
  wrapEndpointList,
  wrapFormatDocURL,
  wrapLivePreview,
  wrapPreview,
  wrapTabCondition,
  wrapUploadHandlers,
} from '../../config/wrapRequest.js';
import type { MapVectorField } from '../../database/types.js';
import { recordAppErrorResult } from '../../errors/afterError.js';
import { withAIFieldSelect } from '../../fields/baseFields/ai/select.js';
import {
  type ScopedAutonumber,
  scopedAutonumberIndexes,
} from '../../fields/baseFields/autonumber/scope.js';
import type { OnAutonumber, OnAutonumberKey } from '../../fields/config/sanitizeSystemKinds.js';
import { sanitizeVectorFields } from '../../fields/config/sanitizeVector.js';
import {
  wrapFieldRequestFunctions,
  wrapRequestFunction,
} from '../../fields/config/wrapRequestFunctions.js';
import { pieceInstanceDefinition } from '../../pieces/definePiece.js';
import { toPayloadCollectionConfig, toPayloadFields } from '../../seams/config.js';
import { buildSearchEndpoints } from '../../search/endpoints.js';
import type { SearchIndexDescriptors } from '../../search/types.js';
import { missingFileHandler } from '../../uploads/missingFile.js';
import { isRecord } from '../../utilities/isRecord.js';
import type { CollectionAdminComponents, CollectionConfig } from './types.js';

const SAME_SITE = { lax: 'Lax', none: 'None', strict: 'Strict' } as const;

type PayloadCookies = PayloadAuth['cookies'];

function toPayloadCookies({
  sameSite,
  ...cookies
}: NonNullable<AuthConfig['cookies']>): PayloadCookies {
  return { ...cookies, ...(sameSite ? { sameSite: SAME_SITE[sameSite] } : {}) };
}

type PayloadAuth = Exclude<NonNullable<PayloadCollectionConfig['auth']>, boolean>;

type PayloadEditViews = NonNullable<
  NonNullable<NonNullable<PayloadCollectionConfig['admin']>['components']>['views']
>['edit'];

type SourceEditViews = NonNullable<NonNullable<CollectionAdminComponents['edit']>['views']>;

function wrapTabConditions(
  editViews: NonNullable<PayloadEditViews>,
  sourceEditViews: SourceEditViews,
): PayloadEditViews {
  const conditions = new Map(
    Object.entries(sourceEditViews).flatMap(([key, view]) =>
      typeof view?.tab?.condition === 'function' ? [[key, view.tab.condition] as const] : [],
    ),
  );

  const wrapped = Object.entries(editViews).flatMap(([key, view]) => {
    const condition = conditions.get(key);

    return view?.tab && condition
      ? [[key, { ...view, tab: { ...view.tab, condition: wrapTabCondition(condition) } }]]
      : [];
  });

  return wrapped.length ? { ...editViews, ...Object.fromEntries(wrapped) } : editViews;
}

function toPayloadLoginWithUsername(
  loginWithUsername: NonNullable<AuthConfig['loginWithUsername']>,
): PayloadAuth['loginWithUsername'] {
  if (typeof loginWithUsername === 'boolean') return loginWithUsername;

  const { allowEmailLogin, ...rest } = loginWithUsername;

  return allowEmailLogin === false
    ? { ...rest, allowEmailLogin, requireUsername: true }
    : { ...rest, ...(allowEmailLogin ? { allowEmailLogin } : {}) };
}

type PayloadCollectionAccess = NonNullable<PayloadCollectionConfig['access']>;

function wrapCollectionAccessFunction<TArgs extends { req?: PayloadRequest }, TResult>(
  access: (args: TArgs) => Promise<TResult> | TResult,
  attachFrogBot: AttachFrogBot,
): (args: TArgs) => Promise<TResult> {
  return async (args) => {
    if (args.req?.payload) await attachFrogBot(args.req);

    return access(args);
  };
}

export function wrapCollectionAccess(
  collection: PayloadCollectionConfig,
  attachFrogBot: AttachFrogBot,
): void {
  const accessConfig = collection.access;

  if (!accessConfig) return;

  const operations = Object.keys(accessConfig) as (keyof PayloadCollectionAccess)[];

  for (const operation of operations) {
    if (operation === 'admin') {
      const { admin } = accessConfig;

      if (typeof admin === 'function') {
        accessConfig.admin = wrapCollectionAccessFunction(admin, attachFrogBot);
      }

      continue;
    }

    const access = accessConfig[operation];

    if (typeof access !== 'function') continue;

    accessConfig[operation] = wrapCollectionAccessFunction(access, attachFrogBot);
  }
}

function sanitizeUpload(
  { slug, upload }: Pick<CollectionConfig, 'slug' | 'upload'>,
  attachFrogBot: AttachFrogBot,
) {
  const { handlers, ...config } = typeof upload === 'object' ? upload : {};

  return {
    ...config,
    staticDir: config.staticDir || `files/${slug}`,
    handlers: [...wrapUploadHandlers(handlers ?? [], attachFrogBot), missingFileHandler(slug)],
  };
}

const warnedPresets = new Set<string>();

function warnQueryPresets(c: CollectionConfig): void {
  if (!c.enableQueryPresets || warnedPresets.has(c.slug)) return;
  if (process.env.NODE_ENV === 'production') return;

  warnedPresets.add(c.slug);

  // eslint-disable-next-line no-console -- config warnings go to the terminal
  console.warn(
    `[frogbot] Collection '${c.slug}' sets enableQueryPresets. FrogBot views don't support query presets: they show on the list view only and don't save its sort.`,
  );
}

export function sanitizeCollection(
  c: CollectionConfig,
  attachFrogBot: AttachFrogBot,
  {
    collections,
    mapVectorField,
    onAutonumber,
    onAutonumberKey,
    search,
    resolveFrogBot,
  }: {
    /** Every collection in the config, so checks can follow a relationship into them. */
    collections?: readonly CollectionConfig[];
    mapVectorField?: MapVectorField;
    onAutonumber?: OnAutonumber;
    onAutonumberKey?: OnAutonumberKey;
    search?: SearchIndexDescriptors;
    resolveFrogBot: ResolveFrogBot;
  },
): PayloadCollectionConfig {
  warnQueryPresets(c);
  const signIn = validateSignIn(c);
  const pluginSignIn = !signIn.length && enablesSignIn(c);
  if (pluginSignIn) assertSignInCollection(c);
  const takesSignIn = signIn.length > 0 || pluginSignIn;
  let collectionViews: CollectionView[] = [];
  const admin = compileCollectionViews({
    collection: c,
    ...(collections ? { collections } : {}),
    onRuntimeViews: (views) => {
      collectionViews = views;
    },
  });

  if (admin?.livePreview) {
    admin.livePreview = wrapLivePreview(c.admin?.livePreview, attachFrogBot);
  }

  if (admin && typeof c.admin?.preview === 'function') {
    admin.preview = wrapPreview(c.admin.preview, attachFrogBot);
  }

  if (admin && typeof c.admin?.formatDocURL === 'function') {
    admin.formatDocURL = wrapFormatDocURL(c.admin.formatDocURL);
  }

  const editViews = admin?.components?.views?.edit;
  const sourceEditViews = c.admin?.components?.edit?.views;
  if (admin?.components?.views && editViews && sourceEditViews) {
    admin.components.views.edit = wrapTabConditions(editViews, sourceEditViews);
  }

  const views = admin?.components?.views;
  const orderable = hasBoardView(c);
  const {
    chat: _chat,
    file: _file,
    message: _message,
    usageLog: _usageLog,
    search: _searchConfig,
    ...collection
  } = c;

  const base = toPayloadCollectionConfig(collection);
  const scopedAutonumbers: ScopedAutonumber[] = [];
  const collectAutonumber: OnAutonumber = (path, scope) => {
    if (scope) scopedAutonumbers.push({ path, scope });
    onAutonumber?.(path, scope);
  };

  const select = withAIFieldSelect(
    c.fields,
    base.select && (wrapRequestFunction(base.select) as typeof base.select),
  );

  const {
    beforeSignIn: _beforeSignIn,
    ...existingHooks
  }: PayloadCollectionConfig['hooks'] & {
    beforeSignIn?: unknown;
  } = base.hooks ?? {};

  const out: PayloadCollectionConfig = {
    ...base,
    fields: toPayloadFields(
      wrapFieldRequestFunctions(
        sanitizeVectorFields({
          collection: c.slug,
          fields: c.fields,
          mapVectorField,
          onAutonumber: collectAutonumber,
          onAutonumberKey,
        }),
      ),
    ),
    ...(admin ? { admin } : {}),
    ...(select ? { select } : {}),
    ...(c.upload ? { upload: sanitizeUpload(c, attachFrogBot) } : {}),
    ...(orderable ? { orderable: true } : {}),
    ...(c.chat === true
      ? {
          admin: {
            ...admin,
            components: {
              ...admin?.components,
              views: {
                ...views,
                edit: views?.edit?.root
                  ? views.edit
                  : { root: { Component: '@frogbotai/ui/admin/rsc#ChatView' } },
              },
            },
          },
        }
      : {}),
  };

  const Icon = collectionIconComponent(c.admin?.icon);
  if (Icon) out.admin = { ...out.admin, components: { ...out.admin?.components, Icon } };

  const scopedIndexes = scopedAutonumberIndexes({ collection: out, entries: scopedAutonumbers });

  if (scopedIndexes.length) out.indexes = [...(out.indexes ?? []), ...scopedIndexes];

  const auth = c.auth !== undefined && c.auth !== false;

  if (auth && c.versions === undefined) out.versions = false;

  if (c.admin && Object.hasOwn(c.admin, 'defaultDocumentLayout')) {
    throw new Error(
      `[frogbot] Collection '${c.slug}' admin.defaultDocumentLayout isn't a FrogBot option: the first entry in admin.views is the default view, so list a gallery view first for a grid. See https://docs.frogbot.ai/admin/collection-gallery.`,
    );
  }

  if (c.admin?.components && Object.hasOwn(c.admin.components, 'Icon')) {
    throw new Error(
      `[frogbot] Collection '${c.slug}' admin.components.Icon isn't a FrogBot option: set admin.icon to a built-in icon name or a component path. See https://docs.frogbot.ai/admin/admin-navigation#collection-icons-and-placement.`,
    );
  }

  if (typeof c.auth === 'object') {
    if (Object.hasOwn(c.auth, 'useAPIKey')) {
      throw new Error(
        `[frogbot] Collection '${c.slug}' auth has no built-in API keys. Remove useAPIKey and see https://docs.frogbot.ai/authentication/api-keys.`,
      );
    }

    validateMaxSessionAge({ slug: c.slug, auth: c.auth });
    const {
      maxSessionAge: _maxSessionAge,
      signIn: _signIn,
      signInErrorURL: _signInErrorURL,
      strategies,
      cookies,
      forgotPassword,
      loginWithUsername,
      verify,
      ...collectionAuth
    } = c.auth;

    const sessionStrategy =
      takesSignIn && c.auth.disableLocalStrategy ? [buildSignInStrategy(c.slug)] : [];

    out.auth = {
      ...collectionAuth,
      ...(loginWithUsername !== undefined
        ? { loginWithUsername: toPayloadLoginWithUsername(loginWithUsername) }
        : {}),
      ...(cookies ? { cookies: toPayloadCookies(cookies) } : {}),
      ...(verify !== undefined
        ? { verify: typeof verify === 'object' ? wrapAuthEmail(verify, attachFrogBot) : verify }
        : {}),
      ...(forgotPassword ? { forgotPassword: wrapAuthEmail(forgotPassword, attachFrogBot) } : {}),
      ...(strategies || sessionStrategy.length
        ? {
            strategies: [
              ...wrapAuthStrategies({
                collection: c.slug,
                strategies: strategies ?? [],
                resolveFrogBot,
              }),
              ...sessionStrategy,
            ],
          }
        : {}),
    };
  }

  const existingCustom = (c.custom ?? {}) as Record<string, unknown>;
  const {
    auth: _auth,
    collectionViews: _collectionViews,
    panel: _panel,
    search: _search,
    signIn: _customSignIn,
    signInCollection: _signInCollection,
    ...existingFrogBot
  } = isRecord(existingCustom.frogbot) ? existingCustom.frogbot : {};

  out.custom = {
    ...existingCustom,
    frogbot: {
      ...existingFrogBot,
      auth,
      collectionViews,
      ...(c.admin?.components?.panel ? { panel: c.admin.components.panel } : {}),
      ...(search ? { search } : {}),
      ...(takesSignIn ? { signInCollection: true } : {}),
      ...(signIn.length
        ? {
            signIn: signIn.map((method) => {
              const { label, icon } = pieceInstanceDefinition(method);
              validateAdminIcon(icon);

              return { slug: method.slug, piece: method.piece, label, ...(icon ? { icon } : {}) };
            }),
          }
        : {}),
    },
  };

  const setupFrogBot = (args: { req: PayloadRequest }) => bootstrapFrogBot(args, attachFrogBot);
  const { afterError, afterLogout, afterMe } = existingHooks;
  const maxSessionAge = typeof c.auth === 'object' ? c.auth.maxSessionAge : undefined;
  const sessionAge = maxSessionAge
    ? sessionAgeHooks({ collection: c.slug, maxSessionAge })
    : undefined;

  out.hooks = {
    ...existingHooks,
    beforeOperation: [
      setupFrogBot,
      ...(sessionAge ? [sessionAge.beforeOperation] : []),
      ...(existingHooks.beforeOperation ?? []),
    ],
    ...(sessionAge
      ? {
          refresh: [sessionAge.check, ...(existingHooks.refresh ?? []), sessionAge.sign],
          afterRefresh: [sessionAge.guard, ...(existingHooks.afterRefresh ?? [])],
        }
      : {}),
    ...(afterMe?.length ? { afterMe: [setupFrogBot, ...afterMe] } : {}),
    ...(afterLogout?.length ? { afterLogout: [setupFrogBot, ...afterLogout] } : {}),
    ...(afterError?.length
      ? {
          afterError: [
            setupFrogBot,
            ...afterError.map((hook): PayloadCollectionAfterErrorHook => async (args) => {
              const result = await hook(args);

              recordAppErrorResult(args.req, result);

              return result;
            }),
          ],
        }
      : {}),
  };

  out.hooks = Object.fromEntries(
    Object.entries(out.hooks).map(([name, hooks]) => [
      name,
      Array.isArray(hooks) && hooks.length ? hooks.map(wrapRequestFunction) : hooks,
    ]),
  );

  out.endpoints = wrapEndpointList(
    [
      ...(signIn.length
        ? buildSignInEndpoints({
            collectionSlug: c.slug,
            methods: signIn,
            errorURL: typeof c.auth === 'object' ? c.auth.signInErrorURL : undefined,
          })
        : []),
      ...(c.endpoints || []),
      ...(search ? buildSearchEndpoints({ collection: c.slug }) : []),
      ...buildAggregateEndpoints({ collection: c.slug }),
    ],
    attachFrogBot,
  );

  return out;
}
