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

A proxy in front of smolvm can take a user name and password in the URL instead of `tls`. FrogBot never stores or prints them.

The adapter only says how to reach smolvm. Each VM's image, size, env vars, network and credentials go in `frogbot.vm.create({ machine })`, in FrogBot's own names, and the adapter turns them into smolvm's request. smolvm keeps credential values outside the VM and sends each one only to the hosts it lists. A host in `network` lets its subdomains through too. `access` sets who besides a VM's owner may read or use it.

smolvm publishes a machine's ports on its own loopback, so `endpoint` (the `ports` capability) works only with a server on the same host. With a server on another host, `frogbot.vm` throws `vm.unsupported` for it.

## Several servers

A team that runs a placement service in front of several smolvm servers writes a small adapter in its own app on the `VMAdapter` type from `frogbot/vm`, and reuses this package's client for exec sessions and files:

```ts
import { createSmolvmMachineClient, smolvmDriver } from '@frogbotai/vm-smolvm';

connect: async ({ binding }) =>
  smolvmDriver(createSmolvmMachineClient({ url: binding.url, headers, machine: binding.machine })),
```
