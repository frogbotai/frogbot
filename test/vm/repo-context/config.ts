import { codingTools } from 'frogbot/tools';
import { fakeVMAdapter } from 'frogbot/vm/testing';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';
import { testPort } from '../../__helpers/shared/testPorts.js';

const fake = fakeVMAdapter();
const coder = { instructions: 'Help.', environment: 'repos', tools: [...codingTools()] };

export default await buildTestConfig({
  collections: [
    { slug: 'users', auth: true, access: openAccess, fields: [] },
    { slug: 'chats', chat: true, access: openAccess, fields: [] },
  ],
  ai: {
    defaultModel: 'test/gpt-4.1-mini' as never,
    providers: {
      test: {
        type: 'openai-compatible',
        baseUrl: `http://127.0.0.1:${testPort(3978)}/v1`,
        apiKey: 'test-key',
        models: [{ id: 'gpt-4.1-mini', mode: 'chat', limit: { context: 4_000 } }],
      },
    },
  },
  agents: [
    { ...coder, slug: 'coder', environment: () => 'repos' },
    { ...coder, slug: 'public', access: () => true },
    { ...coder, slug: 'disabled', repoContext: false },
    { ...coder, slug: 'denied', tools: [...codingTools({ access: () => false })] },
    { slug: 'plain', instructions: 'Help.', tools: [...codingTools()] },
    { slug: 'web', instructions: 'Help.', environment: 'repos' },
  ],
  vm: {
    ...fake,
    machineFor: () => ({}),
    async start(args) {
      await fake.start(args);

      const { files } = await fake.connect(args);

      for (const name of ['api', 'web']) {
        await files.mkdir({ path: name + '/.git' });
        await files.write({ path: name + '/AGENTS.md', body: Buffer.from(name + '-rules') });
        await files.write({ path: name + '/item.ts', body: Buffer.from('before') });
      }

      await files.write({ path: 'AGENTS.md', body: Buffer.from('workspace-rules') });
    },
  },
});
