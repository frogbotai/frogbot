import type { MultiTenantPluginConfig as PayloadMultiTenantPluginConfig } from '@payloadcms/plugin-multi-tenant/types';
import type {
  AccessArgs,
  AccessResult,
  ArrayField,
  CollectionSlug,
  Field,
  RelationshipField,
  TypedUser,
} from 'frogbot';

/** The collection access operations a tenant override can change. */
export type TenantAccessKey =
  'create' | 'delete' | 'read' | 'readVersions' | 'unlock' | 'update' | 'validate';

/** Changes the access result the plugin computed for one operation. */
export type TenantAccessOverride = (
  args: AccessArgs & { accessKey: TenantAccessKey; accessResult: AccessResult },
) => AccessResult | Promise<AccessResult>;

/** Overrides for the `tenant` relationship field the plugin adds. */
export type TenantFieldOverrides = Pick<
  SingleRelationshipField,
  | 'access'
  | 'admin'
  | 'defaultValue'
  | 'filterOptions'
  | 'hasMany'
  | 'hooks'
  | 'label'
  | 'saveToJWT'
  | 'validate'
> & { name?: string };

type SingleRelationshipField = Extract<RelationshipField, { relationTo: string }>;

export type MultiTenantCollectionOptions = {
  /** Changes the access result the plugin computed. */
  accessResultOverride?: TenantAccessOverride;
  /** The collection defines its own tenant field, so the plugin adds none. */
  customTenantField?: boolean;
  /** One record per tenant, edited like a global. */
  isGlobal?: boolean;
  tenantFieldOverrides?: Omit<TenantFieldOverrides, 'name'>;
  /** Filters relationship options by the picked tenant. Default `true`. */
  useBaseFilter?: boolean;
  /** Filters the list view by the picked tenant. Default `true`. */
  useBaseListFilter?: boolean;
  /** Limits access to the user's tenants. Default `true`. */
  useTenantAccess?: boolean;
};

type TenantsArrayField =
  | {
      arrayFieldAccess?: ArrayField['access'];
      arrayFieldName?: string;
      arrayTenantFieldName?: string;
      includeDefaultField?: true;
      rowFields?: Field[];
      tenantFieldAccess?: RelationshipField['access'];
    }
  | {
      arrayFieldName?: string;
      arrayTenantFieldName?: string;
      includeDefaultField: false;
    };

export type MultiTenantPluginOptions<S extends CollectionSlug = CollectionSlug> = {
  /** Deletes a tenant's records, and removes it from users, when the tenant is deleted. Default `true`. */
  cleanupAfterTenantDelete?: boolean;
  /** The tenant-scoped collections. */
  collections: { [K in S]?: MultiTenantCollectionOptions };
  debug?: boolean;
  enabled?: boolean;
  i18n?: PayloadMultiTenantPluginConfig['i18n'];
  tenantField?: TenantFieldOverrides;
  /** The array on the users collection that lists each user's tenants. */
  tenantsArrayField?: TenantsArrayField;
  /** The picker's label. No label by default. */
  tenantSelectorLabel?: PayloadMultiTenantPluginConfig['tenantSelectorLabel'];
  /** The tenants collection. Default `'tenants'`. */
  tenantsSlug?: CollectionSlug;
  /** Lets a user, such as an admin, see every tenant. */
  userHasAccessToAllTenants?: (user: TypedUser) => boolean;
  usersAccessResultOverride?: TenantAccessOverride;
  useTenantsCollectionAccess?: boolean;
  useTenantsListFilter?: boolean;
  useUsersTenantFilter?: boolean;
};
