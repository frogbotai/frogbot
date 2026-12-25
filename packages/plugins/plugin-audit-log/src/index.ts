import { definePlugin, type FrogBotConfig, type Plugin } from 'frogbot';
import { retentionTask } from 'frogbot/jobs';

import { createAuditLogCollection, defaultAuditSlug } from './collection.js';
import { activityField, auditLogCustomKey } from './fields/activity.js';
import { createAfterChangeHook, createAfterDeleteHook } from './hooks.js';
import type { AuditCollectionSelection, AuditLogPluginOptions } from './types.js';

export { computeChanges } from './diff.js';
export { activityField };
export type {
  AuditCollectionOverrides,
  AuditCollectionSelection,
  AuditEntry,
  AuditEntryArgs,
  AuditEntryFn,
  AuditLogPluginOptions,
  AuditOperation,
  AuditSnapshot,
} from './types.js';

type AuditLogResolvedOptions = AuditLogPluginOptions &
  Required<Pick<AuditLogPluginOptions, 'operations'>> & { auditSlug: string };

declare module 'frogbot' {
  interface RegisteredPlugins {
    'plugin-audit-log': AuditLogResolvedOptions;
  }
}

function userSlug(config: FrogBotConfig): string {
  const authSlugs = config.collections
    .filter((collection) => collection.auth !== undefined && collection.auth !== false)
    .map((collection) => collection.slug);

  if (authSlugs.length === 0) return 'users';
  if (authSlugs.length === 1) return authSlugs[0];
  if (config.admin?.user && authSlugs.includes(config.admin.user)) return config.admin.user;
  throw new Error('[plugin-audit-log] Set admin.user when multiple auth collections exist.');
}

function selected(slug: string, selection: AuditCollectionSelection | undefined): boolean {
  if (!selection) return true;
  if (Array.isArray(selection)) return selection.includes(slug);
  if (selection.include && !selection.include.includes(slug)) return false;

  return !selection.exclude?.includes(slug);
}

const auditLog = definePlugin<AuditLogResolvedOptions>({
  slug: 'plugin-audit-log',
  order: 90,
  plugin: ({ config, options }) => {
    const auditSlug = options.auditSlug;
    const operations = new Set(options.operations);

    if (config.collections.some((collection) => collection.slug === auditSlug)) {
      throw new Error(`[plugin-audit-log] Collection slug '${auditSlug}' already exists.`);
    }

    const collections = config.collections.map((collection) => {
      if (collection.slug === auditSlug || !selected(collection.slug, options.collections)) {
        return collection;
      }

      const hookOptions = {
        auditSlug,
        collectionSlug: collection.slug,
        entry: options.entry,
        blocks: config.blocks ?? [],
        fields: collection.fields,
        ipAddress: options.ipAddress ?? false,
        operations,
        snapshot: options.snapshot ?? 'never',
        trustProxy: options.trustProxy ?? false,
      };

      return {
        ...collection,
        hooks: {
          ...collection.hooks,
          afterChange: [
            ...(collection.hooks?.afterChange ?? []),
            ...(operations.has('create') || operations.has('update')
              ? [createAfterChangeHook(hookOptions)]
              : []),
          ],
          afterDelete: [
            ...(collection.hooks?.afterDelete ?? []),
            ...(operations.has('delete') ? [createAfterDeleteHook(hookOptions)] : []),
          ],
        },
      };
    });

    const auditCollection = createAuditLogCollection({
      userSlug: userSlug(config),
      overrides: options.overrides ?? {},
      ipAddress: options.ipAddress ?? false,
    });

    const { retention } = options;
    const prune = retention
      ? [retentionTask({ collection: auditSlug, dateField: 'timestamp', retention })]
      : [];

    return {
      ...config,
      collections: [...collections, auditCollection],
      custom: { ...config.custom, [auditLogCustomKey]: { auditSlug } },
      jobs: { ...config.jobs, tasks: [...(config.jobs?.tasks ?? []), ...prune] },
    };
  },
});

export function auditLogPlugin(options: AuditLogPluginOptions = {}): Plugin {
  const resolved: AuditLogResolvedOptions = {
    ...options,
    auditSlug: options.overrides?.slug ?? defaultAuditSlug,
    operations: options.operations ?? ['create', 'update', 'delete'],
  };

  if (!resolved.auditSlug) throw new Error('[plugin-audit-log] overrides.slug cannot be empty.');
  if (resolved.operations.length === 0) {
    throw new Error('[plugin-audit-log] operations cannot be empty.');
  }

  return auditLog(resolved);
}
