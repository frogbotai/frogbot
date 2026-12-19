import { avatarField, type CollectionConfig } from 'frogbot';

export const Users: CollectionConfig = {
  slug: 'users',
  admin: { icon: 'people', settings: true },
  auth: true,
  fields: [{ name: 'name', type: 'text' }, avatarField()],
};
