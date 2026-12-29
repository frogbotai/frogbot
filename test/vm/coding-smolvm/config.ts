import { smolvmAdapter } from '@frogbotai/vm-smolvm';
import type { CollectionConfig } from 'frogbot';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';

const Users: CollectionConfig = { slug: 'users', auth: true, access: openAccess, fields: [] };

const Chats: CollectionConfig = { slug: 'chats', chat: true, access: openAccess, fields: [] };

export default await buildTestConfig({
  collections: [Users, Chats],
  vm: smolvmAdapter({ url: process.env.SMOLVM_URL ?? 'http://127.0.0.1:8080' }),
});
