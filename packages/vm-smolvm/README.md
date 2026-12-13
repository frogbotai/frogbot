# @frogbotai/vm-smolvm

[smolvm](https://github.com/smol-machines/smolvm) VM adapter for [FrogBot](https://github.com/frogbotai/frogbot).

`frogbot.vm` gives server code a machine: create it, run commands that survive a dropped connection, read and write its files, and reach a port in it. This adapter talks to one `smolvm serve` server.

## Installation

```bash
pnpm add @frogbotai/vm-smolvm
```

## Configuration

```ts
import { buildConfig } from 'frogbot';
import { smolvmAdapter } from '@frogbotai/vm-smolvm';

export default buildConfig({
  vm: smolvmAdapter({
    url: process.env.SMOLVM_URL ?? 'http://127.0.0.1:8080',
    machine: { image: 'node:22' },
  }),
});
```

Plain `http://` works for a server on the same host only. For another host, smolvm serves over mutual TLS, so pass `https://` and the certificates:

```ts
smolvmAdapter({
  url: 'https://vm-1.internal:8443',
  tls: { ca: readFileSync('ca.pem'), cert: readFileSync('app.pem'), key: readFileSync('app.key') },
});
```

`machine` adds fields to smolvm's create body, such as `image`, `cpus`, `memoryMb` or the `credentials` bindings whose values `frogbot.vm.start` sends. `access` sets who besides a VM's owner may read or use it.

## Several servers

A team that runs a placement service in front of several smolvm servers writes a small adapter in its own app on the `VMAdapter` type from `frogbot/vm`, and reuses this package's client for exec sessions and files:

```ts
import { createSmolvmMachineClient, smolvmDriver } from '@frogbotai/vm-smolvm';

connect: async ({ binding }) =>
  smolvmDriver(createSmolvmMachineClient({ url: binding.url, headers, machine: binding.machine })),
```
