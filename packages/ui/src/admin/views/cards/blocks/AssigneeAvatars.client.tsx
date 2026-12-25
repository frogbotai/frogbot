'use client';

import { useConfig } from '@payloadcms/ui';

import { Tooltip } from '../../../../components/tooltip.js';
import { UserAvatar } from '../../../../components/user-avatar.js';
import { useUserAvatar } from '../../../utilities/useUserAvatar.js';
import { getPath } from '../../cells.js';
import { resolveFieldAtPath } from '../../fieldPath.js';
import type { CardRow } from '../RecordCard.js';
import { useCardContext } from './CardContext.client.js';

const SHOWN = 3;

type UserDoc = Record<string, unknown> & { id?: unknown };

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** The populated users at a path, single or `hasMany`; ids that didn't populate are left out. */
export function readUsers(value: unknown): UserDoc[] {
  return (Array.isArray(value) ? value : [value]).filter(
    (item): item is UserDoc => Boolean(item) && typeof item === 'object',
  );
}

function Person({
  ownFile,
  size,
  user,
  userTitle,
}: {
  ownFile: boolean;
  size: number;
  user: UserDoc;
  userTitle: string;
}) {
  const fileURL = ownFile ? (text(user.thumbnailURL) ?? text(user.url)) : undefined;
  const picture = useUserAvatar()({ ...user, avatarURL: text(user.avatarURL) ?? fileURL });
  const name = text(user[userTitle]);
  const email = text(user.email);
  const label = name ?? email ?? String(user.id ?? '');

  return (
    <Tooltip
      delay={400}
      label={
        <span className="fb-card__person">
          <span>{label}</span>
          {email && email !== label ? <span className="fb-card__person-email">{email}</span> : null}
        </span>
      }
    >
      <span aria-label={label} className="fb-card__avatar" role="img">
        <UserAvatar colorSeed={label} {...picture} name={name} size={size} />
      </span>
    </Tooltip>
  );
}

/**
 * The people in a relationship to the users collection, at 22px: their `avatarField()` photo,
 * else their own file when the users collection is an upload collection, else their colored
 * initials, with the name and email on hover. Several overlap, three at most, then "+2".
 */
export function AssigneeAvatars({
  field: path,
  row,
  size = 22,
}: {
  /** A relationship to the users collection, single or `hasMany`. */
  field: string;
  row: CardRow;
  size?: number;
}) {
  const { collectionConfig, userSlug } = useCardContext();
  const { getEntityConfig } = useConfig();
  const field = resolveFieldAtPath(collectionConfig.fields, path)?.field;

  if (field?.type !== 'relationship' || field.relationTo !== userSlug) return null;

  const users = readUsers(getPath(row, path));

  if (!users.length) return null;

  const usersConfig = getEntityConfig({ collectionSlug: userSlug });
  const userTitle = usersConfig?.admin?.useAsTitle || 'email';
  const ownFile = Boolean(usersConfig?.upload);
  const rest = users.length - SHOWN;

  return (
    <span className="fb-card__avatars" data-field={path}>
      {users.slice(0, rest > 0 ? SHOWN : users.length).map((user, index) => (
        <Person
          key={String(user.id ?? index)}
          ownFile={ownFile}
          size={size}
          user={user}
          userTitle={userTitle}
        />
      ))}
      {rest > 0 ? <span className="fb-card__avatars-more">+{rest}</span> : null}
    </span>
  );
}
