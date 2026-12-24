# @frogbotai/plugin-environments

Define the machines FrogBot VMs start from in config: image, size, env vars, a repo, setup and start scripts, the hosts the VM may reach, and which secret goes to which host.

```ts
import { createGithub } from '@frogbotai/piece-github';
import { env, environmentsPlugin } from '@frogbotai/plugin-environments';
import { smolvmAdapter } from '@frogbotai/vm-smolvm';
import { buildConfig } from 'frogbot';

const github = createGithub({
  oauth: {
    clientId: process.env.GITHUB_CLIENT_ID!,
    clientSecret: process.env.GITHUB_CLIENT_SECRET!,
  },
});

export default buildConfig({
  vm: smolvmAdapter({ url: process.env.SMOLVM_URL }),
  connections: [{ piece: github, oauth: true }],
  plugins: [
    environmentsPlugin({
      environments: [
        {
          name: 'node-web',
          image: 'node:22',
          size: { cpus: 2, memoryMb: 4096, diskGb: 20 },
          workdir: '/app',
          credentials: {
            GITHUB_TOKEN: { from: github, hosts: ['github.com', 'api.github.com'] },
            NPM_TOKEN: { from: env('NPM_TOKEN'), hosts: ['registry.npmjs.org'] },
          },
          scripts: { setup: 'pnpm install', start: 'pnpm dev' },
          repo: { url: 'https://github.com/acme/app.git' },
        },
      ],
    }),
  ],
});

const vm = await frogbot.vm.create({ environment: 'node-web', user });
await frogbot.vm.start({ id: vm.id, user });
```

Credential values are looked up on every start and resume, from the VM owner's linked account (`from: github`), an app account (`from: { piece: github, as: 'bot' }`) or a server env var (`env('NPM_TOKEN')`), and are stored nowhere. The clone and `setup` script run once per VM under `network.setup` (default `'open'`); afterwards the VM may reach `network.agent` (default `trustedHosts`) and its credentials' hosts.
