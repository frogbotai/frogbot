import type { AvatarFieldArgs, UploadField } from 'frogbot';
import { avatarField } from 'frogbot';
import type { AvatarKind } from 'frogbot/fields';
import { expectTypeOf } from 'vitest';

expectTypeOf(avatarField).returns.toExtend<UploadField>();
expectTypeOf<AvatarFieldArgs['name']>().toEqualTypeOf<string | undefined>();
expectTypeOf<AvatarKind>().toEqualTypeOf<{ type: 'avatar' }>();

avatarField();
avatarField({ name: 'photo', label: 'Photo', required: true, preview: 'large' });

// @ts-expect-error a user has one photo
avatarField({ hasMany: true });

// @ts-expect-error the files collection is found for you
avatarField({ relationTo: 'files' });

// @ts-expect-error the photo is stored
avatarField({ virtual: true });
