'use client';

import type { OptionColor } from '@frogbotai/protocol';
import type { ReactNode } from 'react';

import { OptionPill } from '../components/option-pill.js';
import type { ResolvedUserAvatar } from '../components/resolve-user-avatar.js';
import { Tooltip } from '../components/tooltip.js';
import { UserAvatar } from '../components/user-avatar.js';

/**
 * A person a column stands for, when the board groups by a relationship to the users collection:
 * their id, name and picture from `resolveUserAvatar`.
 */
export type BoardColumnUser = ResolvedUserAvatar & { id: number | string; name?: string };

/** A board column as its header sees it. */
export type BoardColumnInfo = {
  color?: OptionColor;
  key: string;
  /** `option` for a select, radio or checkbox value; `user` for a person; `relation` for another document. */
  kind?: 'option' | 'relation' | 'user';
  label: string;
  user?: BoardColumnUser;
};

/** Props for the built-in column header, and for a `ColumnHeader` built on it. */
export type DefaultColumnHeaderProps = {
  /** Shown after the count, such as a `ColumnTotal`. */
  children?: ReactNode;
  column: BoardColumnInfo;
  count: number;
  /** The plural noun in the count's tooltip: "15 cards in To do". @default 'cards' */
  noun?: { plural: string; singular: string };
};

/**
 * The built-in column header: the option's pill (gray without a color), a person's avatar and
 * name, or a plain name, then the count with "15 cards in To do" on hover, then `children`.
 * The no-value column reads in secondary text.
 */
export function DefaultColumnHeader({
  children,
  column,
  count,
  noun = { plural: 'cards', singular: 'card' },
}: DefaultColumnHeaderProps) {
  let title: ReactNode;

  if (column.key === '') {
    title = (
      <span className="frog-board__column-label frog-board__column-label--none">
        {column.label}
      </span>
    );
  } else if (column.kind === 'option' || column.color) {
    title = <OptionPill color={column.color ?? 'gray'}>{column.label}</OptionPill>;
  } else if (column.kind === 'user') {
    title = (
      <span className="frog-board__column-person">
        <UserAvatar
          colorSeed={column.key}
          {...column.user}
          name={column.user?.name ?? column.label}
          size={20}
        />
        <span className="frog-board__column-label">{column.label}</span>
      </span>
    );
  } else {
    title = <span className="frog-board__column-label">{column.label}</span>;
  }

  return (
    <span className="frog-board__column-heading">
      {title}
      <Tooltip label={`${count} ${count === 1 ? noun.singular : noun.plural} in ${column.label}`}>
        <span className="frog-board__column-count">{count}</span>
      </Tooltip>
      {children}
    </span>
  );
}
