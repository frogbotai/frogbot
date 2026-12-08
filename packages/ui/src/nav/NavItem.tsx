'use client';

import { type ComponentType, createElement, type ReactNode, useContext } from 'react';

import { Tooltip } from '../components/tooltip.js';
import { isRenderableNode } from '../lib/isRenderableNode.js';
import { useActiveLink } from './activeLink.js';
import { useNavAdapter } from './adapter.js';
import { SidebarOpenContext } from './sidebarState.js';

export type NavItemIcon = ComponentType<{ className?: string; size?: number }> | ReactNode;

export type NavItemProps = {
  active?: boolean;
  className?: string;
  icon?: NavItemIcon;
  label: string;
  labelClassName?: string;
  path: string;
};

const baseClass = 'fb-nav-item';

export function NavItem({
  active: activeProp,
  className,
  icon,
  label,
  labelClassName,
  path,
}: NavItemProps) {
  const { Link, pathname } = useNavAdapter();
  const chosen = useActiveLink(path, pathname, { skip: activeProp !== undefined });
  const active = activeProp ?? chosen;
  const { open } = useContext(SidebarOpenContext);

  return (
    <Tooltip delay={0} disabled={open} label={label} side="right">
      <Link
        aria-current={active ? 'page' : undefined}
        aria-label={open ? undefined : label}
        className={[
          baseClass,
          className,
          active && `${baseClass}--active`,
          icon && `${baseClass}--with-icon`,
        ]
          .filter(Boolean)
          .join(' ')}
        href={path}
      >
        {icon ? (
          <span aria-hidden="true" className={`${baseClass}__icon`}>
            {isRenderableNode(icon)
              ? icon
              : createElement(icon as ComponentType<{ className?: string; size?: number }>, {
                  className: `${baseClass}__icon-svg`,
                  size: 20,
                })}
          </span>
        ) : null}
        <span className={[`${baseClass}__label`, labelClassName].filter(Boolean).join(' ')}>
          {label}
        </span>
      </Link>
    </Tooltip>
  );
}
