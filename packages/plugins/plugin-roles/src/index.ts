import {
  type CollectionAccess,
  type CollectionConfig,
  definePlugin,
  type Field,
  type FrogBotConfig,
  type OnInit,
  type Plugin,
} from 'frogbot';
import { formatLabels } from 'payload';

import { bindCompiledAccess, compiledAccess, isCompiledAccess } from './allow.js';
import { bindAgents } from './bindAgents.js';
import { assertListed, nearest } from './errors.js';
import { withRolesFromClaims } from './fromClaims.js';
import { defaultRoleResolver, resolveRequestRoles, withRoleResolver } from './resolve.js';
import type { NormalizedRole, RoleResolver, RolesPluginOptions } from './types.js';
import { normalizeRoles } from './types.js';

type RolesTypeTransform = NonNullable<NonNullable<FrogBotConfig['typescript']>['schema']>[number];

export { allow } from './allow.js';
export { firstUserIsAdmin } from './firstUserIsAdmin.js';
export type { RolesFromClaim, RolesFromClaims } from './fromClaims.js';
export { getRoles, hasRole, isLoggedIn, ownRows, rolesOf, viaApiKey } from './predicates.js';
export type {
  Clause,
  ClauseFunction,
  OwnClause,
  RoleClause,
  RoleEntry,
  RoleResolver,
  RolesFieldAccess,
  RoleSlug,
  RolesPluginOptions,
} from './types.js';

type RolesResolvedOptions = Omit<RolesPluginOptions, 'roles'> & { roles: NormalizedRole[] };

declare module 'frogbot' {
  interface RegisteredPlugins {
    'plugin-roles': RolesResolvedOptions;
  }
}

function onInitList(config: FrogBotConfig): OnInit[] {
  if (config.onInit === undefined) return [];

  return Array.isArray(config.onInit) ? config.onInit : [config.onInit];
}

function withRolesType(config: FrogBotConfig, roleSlugs: readonly string[]): FrogBotConfig {
  const transform: RolesTypeTransform = ({ jsonSchema }) => ({
    ...jsonSchema,
    properties: {
      ...jsonSchema.properties,
      roles:
        roleSlugs.length === 0 ? { tsType: 'never' } : { type: 'string', enum: [...roleSlugs] },
    },
    required: [...(Array.isArray(jsonSchema.required) ? jsonSchema.required : []), 'roles'],
  });

  return {
    ...config,
    typescript: {
      ...config.typescript,
      schema: [...(config.typescript?.schema ?? []), transform],
    },
  };
}

function bindFields(fields: Field[], roles: ReadonlySet<string>, resolver: RoleResolver): Field[] {
  return fields.map((field) => {
    let next = field;
    if ('access' in next && next.access) {
      const access = Object.fromEntries(
        Object.entries(next.access).map(([operation, value]) => [
          operation,
          isCompiledAccess(value)
            ? bindCompiledAccess(value, {
                booleanOnly: true,
                operation,
                polymorphicOwnFields: new Set(),
                resolver,
                roles,
              })
            : value,
        ]),
      );

      next = { ...next, access };
    }

    if ('fields' in next && Array.isArray(next.fields)) {
      next = { ...next, fields: bindFields(next.fields, roles, resolver) };
    }

    if ('tabs' in next && Array.isArray(next.tabs)) {
      next = {
        ...next,
        tabs: next.tabs.map((tab) => ({
          ...tab,
          fields: bindFields(tab.fields, roles, resolver),
        })),
      };
    }

    return next;
  });
}

function bindCollectionAccess(
  slug: string,
  access: CollectionAccess | undefined,
  listed: ReadonlySet<string>,
  resolver: RoleResolver,
  isPolymorphic: (field: string) => boolean,
): CollectionAccess | undefined {
  if (!access) return undefined;

  return Object.fromEntries(
    Object.entries(access).map(([operation, value]) => {
      if (!isCompiledAccess(value)) return [operation, value];

      assertListed(
        value[compiledAccess].clauses,
        `collection '${slug}' access.${operation}`,
        listed,
      );

      const polymorphicOwnFields = new Set(
        value[compiledAccess].clauses.flatMap((clause) =>
          typeof clause === 'object' && isPolymorphic(clause.own) ? [clause.own] : [],
        ),
      );

      return [
        operation,
        bindCompiledAccess(value, { operation, polymorphicOwnFields, resolver, roles: listed }),
      ];
    }),
  );
}

function bindJobs(
  jobs: NonNullable<FrogBotConfig['jobs']>,
  listed: ReadonlySet<string>,
  resolver: RoleResolver,
): NonNullable<FrogBotConfig['jobs']> {
  const overrides = jobs.jobsCollectionOverrides;
  if (!overrides) return jobs;

  return {
    ...jobs,
    jobsCollectionOverrides: (args) => {
      const collection = overrides(args);

      for (const value of Object.values(collection.access ?? {})) {
        if (!isCompiledAccess(value)) continue;
        if (value[compiledAccess].clauses.some((clause) => typeof clause === 'object')) {
          throw new Error('[plugin-roles] own clauses cannot be used on the jobs collection.');
        }
      }

      return {
        ...collection,
        access: bindCollectionAccess(
          collection.slug,
          collection.access,
          listed,
          resolver,
          () => false,
        ),
      };
    },
  };
}

function bindAccess(
  config: FrogBotConfig,
  roleSlugs: readonly string[],
  resolver: RoleResolver,
): FrogBotConfig {
  const listed = new Set(roleSlugs);
  const collections = config.collections.map((collection) => {
    const fields = namedFields(collection.fields);
    const access = bindCollectionAccess(
      collection.slug,
      collection.access,
      listed,
      resolver,
      (own) => {
        const field = fields.find(({ name }) => name === own);

        return field?.type === 'relationship' && Array.isArray(field.relationTo);
      },
    );

    const create = collection.access?.create;
    const own = isCompiledAccess(create)
      ? create[compiledAccess].clauses.filter((clause) => typeof clause === 'object')
      : [];

    const boundFields = bindFields(collection.fields, listed, resolver);

    if (own.length === 0) return { ...collection, access, fields: boundFields };
    const stamp: NonNullable<
      NonNullable<CollectionConfig['hooks']>['beforeChange']
    >[number] = async ({ data, operation, req }) => {
      if (operation !== 'create' || !req.user) return data;
      const assigned = await resolveRequestRoles(req, resolver);

      return own.reduce(
        (next, clause) =>
          listed.has(clause.role) && assigned.includes(clause.role)
            ? { ...next, [clause.own]: req.user!.id }
            : next,
        data,
      );
    };

    return {
      ...collection,
      access,
      fields: boundFields,
      hooks: {
        ...collection.hooks,
        beforeChange: [...(collection.hooks?.beforeChange ?? []), stamp],
      },
    };
  });

  return {
    ...config,
    collections,
    ...bindAgents(config, listed, resolver),
    ...(config.jobs ? { jobs: bindJobs(config.jobs, listed, resolver) } : {}),
  };
}

function namedFields(fields: Field[]): Array<Field & { name: string }> {
  const result: Array<Field & { name: string }> = [];

  for (const field of fields) {
    if ('name' in field) result.push(field);
    if ('fields' in field && Array.isArray(field.fields)) result.push(...namedFields(field.fields));
    if ('tabs' in field && Array.isArray(field.tabs)) {
      for (const tab of field.tabs) result.push(...namedFields(tab.fields));
    }
  }

  return result;
}

function validateCompiledAccess(config: FrogBotConfig, roleSlugs: readonly string[]): void {
  const authSlug = 'users';
  const listed = new Set(roleSlugs);

  for (const collection of config.collections) {
    const fields = namedFields(collection.fields);

    for (const value of Object.values(collection.access ?? {})) {
      if (!isCompiledAccess(value)) continue;

      for (const clause of value[compiledAccess].clauses) {
        if (typeof clause !== 'object') continue;
        if (clause.own === 'id') {
          if (collection.slug !== authSlug) {
            throw new Error(
              `[plugin-roles] own field 'id' is only valid on the '${authSlug}' auth collection.`,
            );
          }

          continue;
        }

        const field = fields.find(({ name }) => name === clause.own);
        if (!field || field.type !== 'relationship') {
          const suggestion = nearest(
            clause.own,
            fields.map(({ name }) => name),
          );

          throw new Error(
            `[plugin-roles] own field '${clause.own}' on '${collection.slug}' must be a relationship to '${authSlug}'${suggestion ? `; did you mean '${suggestion}'?` : '.'}`,
          );
        }

        const targets = Array.isArray(field.relationTo) ? field.relationTo : [field.relationTo];
        if (!targets.includes(authSlug)) {
          throw new Error(
            `[plugin-roles] own field '${clause.own}' on '${collection.slug}' must target '${authSlug}'.`,
          );
        }
      }
    }

    for (const field of fields) {
      if (!('access' in field) || !field.access) continue;

      for (const value of Object.values(field.access)) {
        if (!isCompiledAccess(value)) continue;

        assertListed(
          value[compiledAccess].clauses,
          `field '${field.name}' of collection '${collection.slug}'`,
          listed,
        );

        if (value[compiledAccess].clauses.some((clause) => typeof clause === 'object')) {
          throw new Error(
            `[plugin-roles] own clauses cannot be used in field access for '${field.name}'.`,
          );
        }
      }
    }
  }
}

const rolesPluginDefinition = definePlugin<RolesResolvedOptions>({
  slug: 'plugin-roles',
  order: 100,
  plugin: ({ config, options }) => {
    const { roles } = options;
    const resolver = options.resolveRoles ?? defaultRoleResolver;
    const roleSlugs = roles.map(({ slug }) => slug);
    if (options.fromClaims && roles.length === 0) {
      throw new Error('[plugin-roles] fromClaims needs roles listed in rolesPlugin().');
    }

    if (roles.length === 0) return withRolesType(config, roleSlugs);

    const authSlug = 'users';
    const fieldName = 'roles';
    const authCollection = config.collections.find(({ slug }) => slug === authSlug);
    if (!authCollection || authCollection.auth === undefined || authCollection.auth === false) {
      if (options.fromClaims) {
        throw new Error('[plugin-roles] fromClaims needs an auth-enabled users collection.');
      }

      return withRolesType(
        {
          ...config,
          onInit: [
            ...onInitList(config),
            (frogbot) => {
              frogbot.logger.warn(
                '[plugin-roles] No auth-enabled users collection is configured; role assignments are unavailable.',
              );
            },
          ],
        },
        roleSlugs,
      );
    }

    if (authCollection.fields.some((field) => 'name' in field && field.name === fieldName)) {
      throw new Error(`[plugin-roles] Auth field '${fieldName}' is already in use.`);
    }

    const field: Field = {
      name: fieldName,
      type: 'select',
      hasMany: true,
      options: roles.map(({ slug, label }) => ({
        label: label ?? formatLabels(slug).singular,
        value: slug,
      })),
      admin: { position: 'sidebar' },
      ...(options.defaultRole === undefined ? {} : { defaultValue: [options.defaultRole] }),
      ...(options.rolesFieldAccess === undefined ? {} : { access: options.rolesFieldAccess }),
    };

    const collections = config.collections.map((collection) =>
      collection.slug !== authSlug
        ? collection
        : {
            ...collection,
            fields: [...collection.fields, field],
          },
    );

    const result = {
      ...config,
      collections,
      custom: withRoleResolver(config.custom, resolver, new Set(roleSlugs)),
    } as FrogBotConfig;

    validateCompiledAccess(result, roleSlugs);

    const bound = bindAccess(result, roleSlugs, resolver);
    const { fromClaims } = options;

    return withRolesType(
      fromClaims
        ? {
            ...bound,
            collections: bound.collections.map((collection) =>
              collection.slug === authSlug
                ? withRolesFromClaims({ collection, fromClaims, roleSlugs, rolesField: fieldName })
                : collection,
            ),
          }
        : bound,
      roleSlugs,
    );
  },
});

export function rolesPlugin(options: RolesPluginOptions = {}): Plugin {
  const roles = normalizeRoles(options.roles ?? []);
  if (options.defaultRole !== undefined) {
    if (!roles.some(({ slug }) => slug === options.defaultRole)) {
      throw new Error(
        `[plugin-roles] defaultRole '${options.defaultRole}' is not listed in rolesPlugin().`,
      );
    }
  }

  return rolesPluginDefinition({ ...options, roles });
}
