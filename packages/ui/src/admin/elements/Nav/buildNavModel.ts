import { getTranslation } from '@payloadcms/translations';
import type { EntityToGroup } from '@payloadcms/ui/shared';
import { groupNavItems } from '@payloadcms/ui/shared';
import type { CustomComponent, SanitizedConfig, ServerProps } from 'payload';
import { EntityType, formatAdminURL } from 'payload/shared';

export type NavConfigItem = { icon?: CustomComponent; label: string; path: string };

type EntityIcon = CustomComponent | string;

export type BuildNavModelProps = {
  config: SanitizedConfig;
  i18n: ServerProps['i18n'];
  /** The links from `resolveNavItems`. Defaults to `admin.components.navItems` when it is an array. */
  navItems?: NavConfigItem[];
  permissions: NonNullable<ServerProps['permissions']>;
  visibleEntities: NonNullable<ServerProps['visibleEntities']>;
};

export type SplitNavGroupsProps = {
  entities: EntityToGroup[];
  i18n: ServerProps['i18n'];
  permissions: NonNullable<ServerProps['permissions']>;
};

export function splitNavGroups({ entities, i18n, permissions }: SplitNavGroupsProps) {
  const defaultLabel = i18n.t('general:collections');
  const groups = groupNavItems(entities, permissions, i18n);

  return {
    groups: groups.filter(({ label }) => label !== defaultLabel),
    ungrouped: groups.find(({ label }) => label === defaultLabel)?.entities ?? [],
  };
}

/** The sidebar group for FrogBot's and plugins' own collections that name no group of their own. */
export const SYSTEM_GROUP = 'System';

function isInternal(entity: EntityToGroup['entity']): boolean {
  const custom = (entity as { custom?: { frogbot?: { internal?: unknown } } }).custom;

  return custom?.frogbot?.internal === true;
}

function withSystemGroup(entities: EntityToGroup[]): EntityToGroup[] {
  return entities.map((item) =>
    item.entity.admin.group === undefined && isInternal(item.entity)
      ? ({
          ...item,
          entity: { ...item.entity, admin: { ...item.entity.admin, group: SYSTEM_GROUP } },
        } as EntityToGroup)
      : item,
  );
}

export function buildCollectionGroups({
  config,
  i18n,
  permissions,
  visibleEntities,
}: BuildNavModelProps) {
  const entities = [
    ...config.collections
      .filter(({ slug }) => visibleEntities.collections.includes(slug))
      .map((entity) => ({ entity, type: EntityType.collection }) satisfies EntityToGroup),
    ...config.globals
      .filter(({ slug }) => visibleEntities.globals.includes(slug))
      .map((entity) => ({ entity, type: EntityType.global }) satisfies EntityToGroup),
  ];

  const entityByKey = new Map(
    entities.map(({ entity, type }) => [`${type}:${entity.slug}`, entity]),
  );

  const mapEntity = (entity: {
    label: Parameters<typeof getTranslation>[0];
    slug: string;
    type: EntityType;
  }) => {
    const label = getTranslation(entity.label, i18n);

    return {
      icon: (entityByKey.get(`${entity.type}:${entity.slug}`)?.admin as { icon?: EntityIcon })
        ?.icon,
      label: typeof label === 'string' ? label : entity.slug,
      path: formatAdminURL({
        adminRoute: config.routes.admin,
        path: `/${entity.type}/${entity.slug}`,
      }),
    };
  };

  const grouped = withSystemGroup(entities.filter(({ entity }) => entity.admin.group !== null));

  const groupByKey = new Map(
    grouped.map(({ entity, type }) => [`${type}:${entity.slug}`, entity.admin.group]),
  );

  const groupName = (entity?: { slug: string; type: EntityType }) => {
    const group = entity && groupByKey.get(`${entity.type}:${entity.slug}`);

    if (typeof group === 'string') return group;

    return group ? (Object.values(group as Record<string, string>)[0] ?? '') : '';
  };

  const { groups, ungrouped } = splitNavGroups({ entities: grouped, i18n, permissions });

  return {
    entities,
    groups: groups
      .map(({ entities: groupedEntities, label }) => ({
        name: groupName(groupedEntities[0]),
        label,
        items: groupedEntities.map(mapEntity),
      }))
      .sort((a, b) => Number(a.label === SYSTEM_GROUP) - Number(b.label === SYSTEM_GROUP)),
    items: ungrouped.map(mapEntity),
    mapEntity,
  };
}

export function buildNavModel({
  config,
  i18n,
  navItems,
  permissions,
  visibleEntities,
}: BuildNavModelProps) {
  const { entities, mapEntity } = buildCollectionGroups({
    config,
    i18n,
    permissions,
    visibleEntities,
  });

  const topLevelItems = entities
    .filter(({ entity, type }) => {
      const entityPermissions = permissions[type]?.[entity.slug];

      return entity.admin.group === null && entityPermissions?.read;
    })
    .map(({ entity, type }) => {
      const label = 'labels' in entity ? entity.labels.plural : entity.label;

      return mapEntity({
        label,
        slug: entity.slug,
        type,
      });
    });

  const configured = (config.admin.components as { navItems?: unknown } | undefined)?.navItems;
  const configuredItems = navItems ?? (Array.isArray(configured) ? configured : []);

  return {
    items: [...(configuredItems as NavConfigItem[]), ...topLevelItems],
  };
}
