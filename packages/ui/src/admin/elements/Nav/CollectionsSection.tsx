import type { CustomComponent, ServerProps } from 'payload';

import FolderIcon from '../../../icons/icons/FolderIcon.js';
import { NavItem } from '../../../nav/NavItem.js';
import { NavSection } from '../../../nav/NavSection.js';
import { buildCollectionGroups, SYSTEM_GROUP } from './buildNavModel.js';
import { CollectionGroup } from './CollectionGroup.client.js';
import { renderNavIcon } from './renderNavIcon.js';

export type CollectionsSectionProps = ServerProps;

const iconClassName = 'fb-nav-item__icon-svg';

const slug = (name: string) =>
  name
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');

const hash = (name: string) => {
  let value = 0x811c9dc5;

  for (const char of name.normalize('NFC')) {
    value = Math.imul(value ^ (char.codePointAt(0) ?? 0), 0x01000193);
  }

  return (value >>> 0).toString(36);
};

const withIds = <T extends { name: string }>(groups: T[]) => {
  const taken = new Set<string>();

  return groups.map((group) => {
    const base = slug(group.name);
    const id = base && !taken.has(base) ? base : [base, hash(group.name)].filter(Boolean).join('-');

    taken.add(id);

    return { ...group, id: `collections-${id}` };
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
