import type { CustomComponent, ServerProps } from 'payload';

import FolderIcon from '../../../icons/icons/FolderIcon.js';
import { NavItem } from '../../../nav/NavItem.js';
import { NavSection } from '../../../nav/NavSection.js';
import { buildCollectionGroups } from './buildNavModel.js';
import { renderNavIcon } from './renderNavIcon.js';

export type CollectionsSectionProps = ServerProps & {
  /** Show the foldable "Collections" header. With `false`, the groups render directly. @default true */
  header?: boolean;
};

const iconClassName = 'fb-nav-item__icon-svg';

export function CollectionsSection({
  header = true,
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

  const renderIcon = (icon?: CustomComponent | string) =>
    renderNavIcon({
      className: iconClassName,
      icon,
      importMap: payload.importMap,
      serverProps: { i18n, payload, permissions, visibleEntities },
      size: 20,
    }) ?? <FolderIcon className={iconClassName} size={20} />;

  const renderItem = (item: (typeof items)[number]) => (
    <NavItem
      className="fb-slide-right-1"
      icon={renderIcon(item.icon)}
      key={item.path}
      label={item.label}
      path={item.path}
    />
  );

  const content = (
    <>
      {items.map(renderItem)}
      {groups.map((group) => (
        <div className="frogbot-collections-section__group" key={group.label}>
          <div className="frogbot-collections-section__group-label">{group.label}</div>
          <div className="frogbot-collections-section__items">{group.items.map(renderItem)}</div>
        </div>
      ))}
    </>
  );

  if (header) {
    return (
      <NavSection id="collections" title={i18n.t('general:collections')}>
        {content}
      </NavSection>
    );
  }

  if (items.length === 0 && groups.length === 0) return null;

  return <div className="frogbot-collections-section">{content}</div>;
}
