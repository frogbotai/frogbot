import { randomUUID } from 'node:crypto';

import { VM_LABEL } from './run.js';
import { check, expectCode } from './testing-assert.js';
import type { VMAdapter, VMCapabilities, VMHostRule } from './types.js';

const LIMITED: { capability: keyof VMCapabilities['network']; rule: VMHostRule }[] = [
  { capability: 'methods', rule: { host: 'example.com', methods: 'get' } },
  { capability: 'paths', rule: { host: 'example.com', paths: ['/only/'] } },
  {
    capability: 'gitPushRefs',
    rule: { host: 'example.com', git: { pushRefs: ['refs/heads/kit'] } },
  },
];

/** An adapter is also called directly, by wrappers, so it refuses a rule limit or credential port it can't serve instead of dropping it. */
export async function checkRefusal(adapter: VMAdapter): Promise<void> {
  for (const { capability, rule } of LIMITED) {
    if (adapter.capabilities.network[capability]) continue;

    const vmId = `kit-${randomUUID()}`;

    await expectCode(`refuse ${capability}`, 'vm.unsupported', () =>
      adapter.create({ vmId, labels: { [VM_LABEL]: vmId }, machine: { network: [rule] } }),
    );
  }

  const ports = adapter.capabilities.network.credentialPorts;

  if (!ports || ports.includes(8443)) return;

  const vmId = `kit-${randomUUID()}`;

  await expectCode('refuse a credential port', 'vm.unsupported', () =>
    adapter.create({
      vmId,
      labels: { [VM_LABEL]: vmId },
      machine: { network: 'none', credentials: { KIT: { hosts: ['example.com:8443'] } } },
    }),
  );
}

/** What a command in the VM sees for a credential: the value only when the adapter puts it in the VM. */
export function checkPlaceholder(adapter: VMAdapter, seen: string, value: string): void {
  const name = 'placeholder';

  if (adapter.capabilities.credentials === 'env') {
    check(name, seen === value, "with `credentials: 'env'` the VM must see the value");

    return;
  }

  check(
    name,
    seen !== '' && !seen.includes(value),
    "with `credentials: 'host'` the VM must see a placeholder, never the value",
  );
}
