'use client';

import type { HTMLAttributes, ReactNode } from 'react';

import ChevronRightIcon from '../icons/icons/ChevronRightIcon.js';
import MoreHorizontalIcon from '../icons/icons/MoreHorizontalIcon.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './dropdown-menu.js';

/** One place in a breadcrumb. The last one is the current place and isn't a link. */
export type BreadcrumbItem = {
  key: string;
  label: ReactNode;
  /** A plain-text name, for the collapsed menu and the tooltip. */
  title?: string;
  onSelect?: () => void;
};

export type BreadcrumbProps = Omit<HTMLAttributes<HTMLElement>, 'children'> & {
  items: readonly BreadcrumbItem[];
  /** How many places show before the middle ones collapse into a ••• menu. Default 3. */
  max?: number;
};

function Crumb({ item, current }: { item: BreadcrumbItem; current: boolean }) {
  if (current || !item.onSelect) {
    return (
      <span
        aria-current={current ? 'page' : undefined}
        className="fb-breadcrumb__current"
        title={item.title}
      >
        {item.label}
      </span>
    );
  }

  return (
    <button
      className="fb-breadcrumb__link fb-slide-up-1"
      onClick={item.onSelect}
      title={item.title}
      type="button"
    >
      {item.label}
    </button>
  );
}

/**
 * Where you are in a hierarchy, such as a folder path. The first place and the last ones stay;
 * the middle collapses into a ••• menu once there are more than `max`.
 */
export function Breadcrumb({ className, items, max = 3, ...props }: BreadcrumbProps) {
  const keep = Math.max(max, 2);
  const collapsed = items.length > keep ? items.slice(1, items.length - (keep - 1)) : [];
  const shown =
    collapsed.length > 0 ? [items[0], ...items.slice(items.length - (keep - 1))] : items;

  return (
    <nav
      aria-label="Breadcrumb"
      className={`fb-breadcrumb${className ? ` ${className}` : ''}`}
      {...props}
    >
      <ol className="fb-breadcrumb__list">
        {shown.map((item, index) =>
          item ? (
            <li className="fb-breadcrumb__item" key={item.key}>
              {index > 0 ? (
                <ChevronRightIcon aria-hidden className="fb-breadcrumb__separator" />
              ) : null}
              {index === 1 && collapsed.length > 0 ? (
                <>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      aria-label="Show hidden folders"
                      className="fb-breadcrumb__more fb-slide-up-1"
                    >
                      <MoreHorizontalIcon aria-hidden />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      {collapsed.map((hidden) => (
                        <DropdownMenuItem key={hidden.key} onSelect={hidden.onSelect}>
                          {hidden.title ?? hidden.label}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <ChevronRightIcon aria-hidden className="fb-breadcrumb__separator" />
                </>
              ) : null}
              <Crumb current={index === shown.length - 1} item={item} />
            </li>
          ) : null,
        )}
      </ol>
    </nav>
  );
}
