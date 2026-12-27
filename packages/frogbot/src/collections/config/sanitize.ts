import type {
  CollectionAfterErrorHook as PayloadCollectionAfterErrorHook,
  CollectionConfig as PayloadCollectionConfig,
  PayloadRequest,
} from 'payload';

import { collectionIconComponent, validateAdminIcon } from '../../admin/icons.js';
import type { CollectionView } from '../../admin/views/types.js';
import { buildAggregateEndpoints } from '../../aggregate/endpoints.js';
import { sessionAgeHooks } from '../../auth/sessionAge.js';
import { buildSignInEndpoints } from '../../auth/signIn/endpoints.js';
import { isSignInCollection } from '../../auth/signIn/isSignInCollection.js';
import { assertSignInCollection, validateSignIn } from '../../auth/signIn/validate.js';
import { compileCollectionViews, hasBoardView } from '../../config/collectionViews.js';
import {
  type AttachFrogBot,
  bootstrapFrogBot,
  type ResolveFrogBot,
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
import type { OnAutonumber, OnAutonumberKey } from '../../fields/config/checkAutonumber.js';
import { sanitizeFields } from '../../fields/config/sanitize.js';
import { originalOf, rememberOriginal } from '../../fields/config/wrappedOriginals.js';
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
import { toPayloadAuth } from './toPayloadAuth.js';
import type { CollectionAdminComponents, CollectionConfig } from './types.js';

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

function toPayloadAdmin(
  c: CollectionConfig,
  attachFrogBot: AttachFrogBot,
): { admin: PayloadCollectionConfig['admin']; views: CollectionView[] } {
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

  let views: CollectionView[] = [];

  let admin = compileCollectionViews({
    collection: c,
    onRuntimeViews: (runtimeViews) => {
      views = runtimeViews;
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

  if (c.chat === true && !editViews?.root) {
    admin = {
      ...admin,
      components: {
        ...admin?.components,
        views: {
          ...admin?.components?.views,
          edit: { root: { Component: '@frogbotai/ui/admin/rsc#ChatView' } },
        },
      },
    };
  }

  const Icon = collectionIconComponent(c.admin?.icon);

  if (Icon) admin = { ...admin, components: { ...admin?.components, Icon } };

  return { admin, views };
}

function toPayloadHooks({
  slug,
  hooks,
  maxSessionAge,
  attachFrogBot,
}: {
  slug: string;
  hooks: PayloadCollectionConfig['hooks'];
  maxSessionAge: number | undefined;
  attachFrogBot: AttachFrogBot;
}): PayloadCollectionConfig['hooks'] {
  const {
    beforeSignIn: _beforeSignIn,
    ...existingHooks
  }: PayloadCollectionConfig['hooks'] & { beforeSignIn?: unknown } = hooks ?? {};

  const { afterError, afterLogout, afterMe } = existingHooks;
  const setupFrogBot = (args: { req: PayloadRequest }) => bootstrapFrogBot(args, attachFrogBot);
  const sessionAge = maxSessionAge
    ? sessionAgeHooks({ collection: slug, maxSessionAge })
    : undefined;

  const withSetup: PayloadCollectionConfig['hooks'] = {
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

  return Object.fromEntries(
    Object.entries(withSetup).map(([name, list]) => [
      name,
      Array.isArray(list) && list.length ? list.map(wrapRequestFunction) : list,
    ]),
  );
}

type PayloadCollectionAccess = NonNullable<PayloadCollectionConfig['access']>;

function wrapCollectionAccessFunction<TArgs extends { req?: PayloadRequest }, TResult>(
  access: (args: TArgs) => Promise<TResult> | TResult,
  attachFrogBot: AttachFrogBot,
): (args: TArgs) => Promise<TResult> {
  const original = originalOf(access);

  const wrapped = async (args: TArgs) => {
    if (args.req?.payload) await attachFrogBot(args.req);

    return original(args);
  };

  rememberOriginal(wrapped, original);

  return wrapped;
}

/**
 * Attaches FrogBot before each access function runs. Payload reuses its `payload-migrations`
 * collection in every build, so one wrapped by an earlier build is wrapped from its original again.
 */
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
    mapVectorField,
    onAutonumber,
    onAutonumberKey,
    search,
    resolveFrogBot,
  }: {
    mapVectorField?: MapVectorField;
    onAutonumber?: OnAutonumber;
    onAutonumberKey?: OnAutonumberKey;
    search?: SearchIndexDescriptors;
    resolveFrogBot: ResolveFrogBot;
  },
): PayloadCollectionConfig {
  warnQueryPresets(c);
  const signIn = validateSignIn(c);
  const pluginSignIn = !signIn.length && isSignInCollection(c);
  if (pluginSignIn) assertSignInCollection(c);
  const takesSignIn = signIn.length > 0 || pluginSignIn;

  const { admin, views: collectionViews } = toPayloadAdmin(c, attachFrogBot);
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

  const out: PayloadCollectionConfig = {
    ...base,
    fields: toPayloadFields(
      wrapFieldRequestFunctions(
        sanitizeFields({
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
  };

  const scopedIndexes = scopedAutonumberIndexes({ collection: out, entries: scopedAutonumbers });

  if (scopedIndexes.length) out.indexes = [...(out.indexes ?? []), ...scopedIndexes];

  const auth = c.auth !== undefined && c.auth !== false;

  if (auth && c.versions === undefined) out.versions = false;

  if (typeof c.auth === 'object') {
    out.auth = toPayloadAuth({
      slug: c.slug,
      auth: c.auth,
      takesSignIn,
      attachFrogBot,
      resolveFrogBot,
    });
  }

  const existingCustom = (c.custom ?? {}) as Record<string, unknown>;
  const {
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

  out.hooks = toPayloadHooks({
    slug: c.slug,
    hooks: base.hooks,
    maxSessionAge: typeof c.auth === 'object' ? c.auth.maxSessionAge : undefined,
    attachFrogBot,
  });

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
