import { multiTenantPlugin as payloadMultiTenantPlugin } from '@payloadcms/plugin-multi-tenant';
import type { MultiTenantPluginConfig as PayloadMultiTenantPluginConfig } from '@payloadcms/plugin-multi-tenant/types';
import { type ArrayField, type CollectionSlug, definePlugin, type Plugin } from 'frogbot';
import {
  attachRegisteredFrogBot,
  fromPayloadConfig,
  mapComponentPaths,
  toPayloadConfig,
  toPayloadField,
  toPayloadFields,
} from 'frogbot/internal';

import type {
  MultiTenantPluginOptions,
  TenantAccessOverride,
  TenantFieldOverrides,
} from './types.js';

export type {
  MultiTenantCollectionOptions,
  MultiTenantPluginOptions,
  TenantAccessKey,
  TenantAccessOverride,
  TenantFieldOverrides,
} from './types.js';

declare module 'frogbot' {
  interface RegisteredPlugins {
    'plugin-multi-tenant': MultiTenantPluginOptions;
  }
}

type PayloadCollectionOptions = NonNullable<PayloadMultiTenantPluginConfig['collections'][string]>;

type PayloadAccessOverride = NonNullable<PayloadCollectionOptions['accessResultOverride']>;

type PayloadTenantField = NonNullable<PayloadMultiTenantPluginConfig['tenantField']>;

const payloadSpecifier = '@payloadcms/plugin-multi-tenant/';

function toFrogBotPath(path: string): string {
  return path.startsWith(payloadSpecifier)
    ? `@frogbotai/plugin-multi-tenant/${path.slice(payloadSpecifier.length)}`
    : path;
}

function toPayloadAccessOverride(
  override: TenantAccessOverride | undefined,
): PayloadAccessOverride | undefined {
  return override && ((args) => override({ ...args, req: attachRegisteredFrogBot(args.req) }));
}

function toPayloadTenantField(
  overrides: TenantFieldOverrides | undefined,
): PayloadTenantField | undefined {
  if (!overrides) return undefined;

  const { admin, name, ...rest } = overrides;
  const { access, defaultValue, filterOptions, hooks, label, saveToJWT } = toPayloadField({
    ...rest,
    name: name ?? 'tenant',
    type: 'relationship',
    relationTo: 'tenants',
  });

  const field = { access, admin, defaultValue, filterOptions, hooks, label, saveToJWT };

  return name ? { ...field, name } : field;
}

function toPayloadArrayAccess(access: ArrayField['access']) {
  return access && toPayloadField({ name: 'tenants', type: 'array', fields: [], access }).access;
}

function toPayloadMultiTenantConfig<S extends CollectionSlug>(
  options: MultiTenantPluginOptions<S>,
): PayloadMultiTenantPluginConfig {
  const {
    collections,
    tenantField,
    tenantsArrayField,
    userHasAccessToAllTenants,
    usersAccessResultOverride,
    ...rest
  } = options;

  return {
    ...rest,
    collections: Object.fromEntries(
      Object.entries<MultiTenantPluginOptions['collections'][CollectionSlug]>(collections).map(
        ([slug, collection]) => {
          if (!collection) return [slug, collection];

          const { accessResultOverride, tenantFieldOverrides, ...collectionRest } = collection;

          return [
            slug,
            {
              ...collectionRest,
              accessResultOverride: toPayloadAccessOverride(accessResultOverride),
              tenantFieldOverrides: toPayloadTenantField(tenantFieldOverrides),
            },
          ];
        },
      ),
    ),
    tenantField: toPayloadTenantField(tenantField),
    tenantSelectorLabel: options.tenantSelectorLabel,
    tenantsArrayField:
      tenantsArrayField && tenantsArrayField.includeDefaultField !== false
        ? {
            ...tenantsArrayField,
            includeDefaultField: true,
            arrayFieldAccess: toPayloadArrayAccess(tenantsArrayField.arrayFieldAccess),
            rowFields: tenantsArrayField.rowFields && toPayloadFields(tenantsArrayField.rowFields),
            tenantFieldAccess: toPayloadTenantField({ access: tenantsArrayField.tenantFieldAccess })
              ?.access,
          }
        : tenantsArrayField,
    userHasAccessToAllTenants:
      userHasAccessToAllTenants && ((user) => userHasAccessToAllTenants(user)),
    usersAccessResultOverride: toPayloadAccessOverride(usersAccessResultOverride),
  };
}

/** Scopes the listed collections to a tenant, and puts a tenant picker in the sidebar. */
export function multiTenantPlugin<const S extends CollectionSlug>(
  options: MultiTenantPluginOptions<S>,
): Plugin {
  return definePlugin<MultiTenantPluginOptions<S>>({
    slug: 'plugin-multi-tenant',
    plugin: async ({ config }) => {
      const result = await payloadMultiTenantPlugin(toPayloadMultiTenantConfig(options))(
        toPayloadConfig(config),
      );

      return fromPayloadConfig(mapComponentPaths(result, toFrogBotPath));
    },
  })(options);
}
