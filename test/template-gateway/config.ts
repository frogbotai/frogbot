import { aiPolicyPlugin } from '@frogbotai/plugin-ai-policy';
import { aiUsagePlugin } from '@frogbotai/plugin-ai-usage';
import { apiKeysPlugin } from '@frogbotai/plugin-api-keys';

import { UsageLogs } from '../../templates/gateway/src/collections/UsageLogs.js';
import { Users } from '../../templates/gateway/src/collections/Users.js';
import {
  apiKeyAccess,
  canRevokeAnyKey,
  ownerRotatesOwnKeys,
  roles,
  usageAccess,
} from '../../templates/gateway/src/roles.js';
import { buildTestConfig } from '../__helpers/shared/buildTestConfig.js';

export default await buildTestConfig({
  collections: [Users, UsageLogs],
  ai: { defaultModel: 'openai/gpt-5.4-mini', providers: { openai: true } },
  plugins: [
    aiPolicyPlugin(),
    aiUsagePlugin({ access: usageAccess }),
    apiKeysPlugin({
      tokenPrefix: 'gate',
      canRevokeAnyKey,
      collection: { access: apiKeyAccess, hooks: { beforeChange: [ownerRotatesOwnKeys] } },
    }),
    roles,
  ],
});
