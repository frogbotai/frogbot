import type { UploadField } from '../../config/types.js';
import { applyFieldKind } from '../applyFieldKind.js';
import { rejectFieldOptions } from '../rejectFieldOptions.js';

export type AvatarKind = { type: 'avatar' };

type SingleUploadField = Extract<UploadField, { hasMany?: false | undefined; relationTo: string }>;

export type AvatarFieldArgs = Partial<
  Omit<SingleUploadField, 'type' | 'relationTo' | 'hasMany' | 'minRows' | 'maxRows' | 'virtual'>
>;

/** Stands in for the files collection's slug until `resolveAvatarFields` sets it at build time. */
export const AVATAR_FILES_PLACEHOLDER = '[frogbot] files collection';

export function avatarField(args: AvatarFieldArgs = {}): SingleUploadField {
  const { name = 'avatar', ...rest } = args;

  rejectFieldOptions({
    factory: 'avatarField',
    field: { ...args, name },
    keys: ['relationTo', 'hasMany', 'minRows', 'maxRows', 'virtual'],
  });

  return applyFieldKind<SingleUploadField>(
    {
      filterOptions: { mimeType: { contains: 'image/' } },
      ...rest,
      name,
      type: 'upload',
      relationTo: AVATAR_FILES_PLACEHOLDER,
    },
    {
      kind: { type: 'avatar' },
      Field: '@frogbotai/ui/admin#AvatarField',
      description: "The user's profile photo: the ID of an image in the files collection",
    },
  );
}
