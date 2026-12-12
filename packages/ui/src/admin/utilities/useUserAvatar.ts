'use client';

import { useConfig } from '@payloadcms/ui';
import { useCallback } from 'react';

import {
  type AvatarUser,
  type ResolvedUserAvatar,
  resolveUserAvatar,
} from '../../components/resolve-user-avatar.js';

/** `resolveUserAvatar` with the app's `admin.avatar` filled in, for admin components. */
export function useUserAvatar(): (user: AvatarUser) => ResolvedUserAvatar {
  const { config } = useConfig();
  const avatar = config.admin?.avatar;

  return useCallback((user: AvatarUser) => resolveUserAvatar({ avatar, user }), [avatar]);
}
