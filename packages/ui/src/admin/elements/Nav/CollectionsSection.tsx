import type { CustomComponent, ServerProps } from 'payload';

import FolderIcon from '../../../icons/icons/FolderIcon.js';
import { NavItem } from '../../../nav/NavItem.js';
import { buildCollectionGroups, SYSTEM_GROUP } from './buildNavModel.js';
import { CollectionGroup } from './CollectionGroup.client.js';
import { renderNavIcon } from './renderNavIcon.js';

export type CollectionsSectionProps = ServerProps;

const iconClassName = 'fb-nav-item__icon-svg';

const groupId = (label: string) =>
  `collections-${label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')}`;

export function CollectionsSection({
  i18n,
  payload,
  permissions,
  visibleEntities,
}: CollectionsSectionProps) {
  if (!payload?.config || !permissions || !visibleEntities) return null;

  const { groups, items } = buildCollectionGroups({
    config: payload.config,
    i18n,
    permissions,
    visibleEntities,
  });

  const navConfig = (payload.config.admin as { nav?: { collapsedGroups?: string[] } } | undefined)
    ?.nav;

  const collapsedGroups = navConfig?.collapsedGroups ?? [SYSTEM_GROUP];

  const renderIcon = (icon?: CustomComponent | string) =>
    renderNavIcon({
      className: iconClassName,
      icon,
      importMap: payload.importMap,
      serverProps: { i18n, payload, permissions, visibleEntities },
      size: 20,
    }) ?? <FolderIcon className={iconClassName} size={20} />;

  const renderItem = (item: (typeof items)[number]) => (
    <NavItem icon={renderIcon(item.icon)} key={item.path} label={item.label} path={item.path} />
  );

  return (
    <CollectionGroup
      id="collections"
      paths={[...items, ...groups.flatMap((group) => group.items)].map(({ path }) => path)}
      title={i18n.t('general:collections')}
    >
      {items.map(renderItem)}
      {groups.map((group) => (
        <CollectionGroup
          defaultCollapsed={collapsedGroups.includes(group.label)}
          id={groupId(group.label)}
          key={group.label}
          paths={group.items.map(({ path }) => path)}
          title={group.label}
        >
          {group.items.map(renderItem)}
        </CollectionGroup>
      ))}
    </CollectionGroup>
  );
}
