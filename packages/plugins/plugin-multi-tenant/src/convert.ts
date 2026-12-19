import type { MultiTenantPluginConfig as PayloadMultiTenantPluginConfig } from '@payloadcms/plugin-multi-tenant/types';
import type { ArrayField } from 'frogbot';
import { attachRegisteredFrogBot, toPayloadField } from 'frogbot/internal';

import type { TenantAccessOverride, TenantFieldOverrides } from './types.js';

type PayloadCollectionOptions = NonNullable<PayloadMultiTenantPluginConfig['collections'][string]>;

type PayloadAccessOverride = NonNullable<PayloadCollectionOptions['accessResultOverride']>;

type PayloadTenantField = NonNullable<PayloadMultiTenantPluginConfig['tenantField']>;

export function toPayloadAccessOverride(
  override: TenantAccessOverride | undefined,
): PayloadAccessOverride | undefined {
  return override && ((args) => override({ ...args, req: attachRegisteredFrogBot(args.req) }));
}

export function toPayloadTenantField(
  overrides: TenantFieldOverrides | undefined,
): PayloadTenantField | undefined {
  if (!overrides) return undefined;

  const { admin, hasMany, name, ...rest } = overrides;
  const { access, defaultValue, filterOptions, hooks, label, saveToJWT, validate } = toPayloadField(
    {
      ...rest,
      name: name ?? 'tenant',
      type: 'relationship',
      relationTo: 'tenants',
    },
  );

  const field = {
    access,
    admin,
    defaultValue,
    filterOptions,
    hasMany,
    hooks,
    label,
    saveToJWT,
    validate,
  };

  return name ? { ...field, name } : field;
}

export function toPayloadArrayAccess(access: ArrayField['access']) {
  return access && toPayloadField({ name: 'tenants', type: 'array', fields: [], access }).access;
}
