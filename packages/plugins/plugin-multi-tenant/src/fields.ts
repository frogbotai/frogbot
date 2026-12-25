import {
  tenantField as payloadTenantField,
  tenantsArrayField as payloadTenantsArrayField,
} from '@payloadcms/plugin-multi-tenant/fields';
import type { ArrayField, Field, RelationshipField, TypedUser } from 'frogbot';
import { fromPayloadField, toPayloadFields } from 'frogbot/internal';

import { toPayloadArrayAccess, toPayloadTenantField } from './convert.js';
import type { TenantFieldOverrides } from './types.js';

export type TenantsArrayFieldOptions = {
  arrayFieldAccess?: ArrayField['access'];
  rowFields?: Field[];
  tenantFieldAccess?: RelationshipField['access'];
  /** Default `'tenants'`. */
  tenantsArrayFieldName?: string;
  /** Default `'tenant'`. */
  tenantsArrayTenantFieldName?: string;
  /** Default `'tenants'`. */
  tenantsCollectionSlug?: string;
};

/** The users' `tenants` array, for a users collection that sets `includeDefaultField: false`. */
export function tenantsArrayField(options: TenantsArrayFieldOptions = {}): Field {
  const { arrayFieldAccess, rowFields, tenantFieldAccess, ...rest } = options;

  return fromPayloadField(
    payloadTenantsArrayField({
      ...rest,
      arrayFieldAccess: toPayloadArrayAccess(arrayFieldAccess),
      rowFields: rowFields && toPayloadFields(rowFields),
      tenantFieldAccess: toPayloadTenantField({ access: tenantFieldAccess })?.access,
    }),
  );
}

export type TenantFieldOptions = {
  /** Default `'tenant'`. */
  name?: string;
  overrides?: Omit<TenantFieldOverrides, 'name'>;
  /** Default `'tenants'`. */
  tenantsArrayFieldName?: string;
  /** Default `'tenant'`. */
  tenantsArrayTenantFieldName?: string;
  /** Default `'tenants'`. */
  tenantsCollectionSlug?: string;
  /** One record per tenant, as `isGlobal` collections have. */
  unique?: boolean;
  userHasAccessToAllTenants?: (user: TypedUser) => boolean;
};

/** The `tenant` field, for a collection that sets `customTenantField: true`. */
export function tenantField(options: TenantFieldOptions = {}): Field {
  const { overrides, userHasAccessToAllTenants, ...rest } = options;

  return fromPayloadField(
    payloadTenantField({
      name: 'tenant',
      tenantsArrayFieldName: 'tenants',
      tenantsArrayTenantFieldName: 'tenant',
      tenantsCollectionSlug: 'tenants',
      unique: false,
      ...rest,
      overrides: toPayloadTenantField(overrides),
      userHasAccessToAllTenants:
        userHasAccessToAllTenants && ((user) => userHasAccessToAllTenants(user)),
    }),
  );
}
