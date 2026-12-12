'use client';

import { useConfig } from '@payloadcms/ui';
import { useCallback } from 'react';

import { type PictureUser, type UserPicture, userPicture } from '../../components/user-picture.js';

/** `userPicture` with the app's `admin.avatar` filled in, for admin components. */
export function useUserPicture(): (user: PictureUser) => UserPicture {
  const { config } = useConfig();
  const avatar = config.admin?.avatar;

  return useCallback((user: PictureUser) => userPicture({ avatar, user }), [avatar]);
}
