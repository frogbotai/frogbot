import type { CustomComponent, ServerProps } from 'payload';

import FolderIcon from '../../../icons/icons/FolderIcon.js';
import { NavItem } from '../../../nav/NavItem.js';
import { NavSection } from '../../../nav/NavSection.js';
import { buildCollectionGroups, SYSTEM_GROUP } from './buildNavModel.js';
import { CollectionGroup } from './CollectionGroup.client.js';
import { renderNavIcon } from './renderNavIcon.js';

export type CollectionsSectionProps = ServerProps;

const iconClassName = 'fb-nav-item__icon-svg';

const slug = (label: string) =>
  label
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '') || 'group';

const withIds = <T extends { label: string }>(groups: T[]) => {
  const seen = new Map<string, number>();

  return groups.map((group) => {
    const base = slug(group.label);
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);

    return { ...group, id: `collections-${count === 1 ? base : `${base}-${count}`}` };
  });
};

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
    <NavSection id="collections" title={i18n.t('general:collections')}>
      {items.map(renderItem)}
      {withIds(groups).map((group) => (
        <CollectionGroup
          defaultCollapsed={collapsedGroups.includes(group.label)}
          id={group.id}
          key={group.label}
          paths={group.items.map(({ path }) => path)}
          title={group.label}
        >
          {group.items.map(renderItem)}
        </CollectionGroup>
      ))}
    </NavSection>
  );
}
