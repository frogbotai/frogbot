import { Forbidden } from 'payload';

import { frogbotError } from '../errors/catalog.js';
import type { FrogBot } from '../frogbot.js';
import type { FrogBotRequest } from '../types/request.js';
import { checkVMAccess, type VMOperationKind } from './access.js';
import { specOf } from './machine.js';
import { findRecord, updateRecord } from './records.js';
import type {
  VM,
  VMAdapter,
  VMCallArgs,
  VMCapabilities,
  VMLabels,
  VMRef,
  VMTargetArgs,
} from './types.js';

/** The label every machine carries, so `lookup` can find it by VM id. */
export const VM_LABEL = 'frogbot-vm';

export function vmLabels(vmId: string): VMLabels {
  return { [VM_LABEL]: vmId };
}

export function requireAdapter(frogbot: FrogBot): VMAdapter {
  const adapter = frogbot.config.vm;

  if (!adapter) {
    throw frogbotError(
      'vm.unconfigured',
      'VMs are not configured. Set `vm` to a VM adapter in your FrogBot config.',
    );
  }

  return adapter;
}

export function requireCapability(adapter: VMAdapter, capability: keyof VMCapabilities): void {
  if (adapter.capabilities[capability] === false) {
    throw frogbotError(
      'vm.unsupported',
      `The '${adapter.name}' VM adapter doesn't support \`${capability}\`.`,
    );
  }
}

export async function resolveRequest(frogbot: FrogBot, args: VMCallArgs): Promise<FrogBotRequest> {
  const req = await frogbot.createRequest(args.req);

  if (args.user !== undefined) req.user = args.user;

  return req;
}

/** The request for a call that makes a VM. With access checked, it needs a user, who becomes the owner. */
export async function resolveCreator(
  frogbot: FrogBot,
  args: VMCallArgs,
): Promise<{ adapter: VMAdapter; req: FrogBotRequest }> {
  const adapter = requireAdapter(frogbot);
  const req = await resolveRequest(frogbot, args);

  if (args.overrideAccess === false && !req.user) throw new Forbidden(req.t);

  return { adapter, req };
}

export function requireID(id: unknown): string {
  if (typeof id !== 'string' || !id) throw frogbotError('vm.invalid', 'A VM call needs an `id`.');

  return id;
}

/** Loads the VM and checks access, so the adapter only ever sees a checked call. */
export async function loadVM({
  args,
  frogbot,
  kind,
}: {
  args: VMTargetArgs;
  frogbot: FrogBot;
  kind: VMOperationKind;
}): Promise<{ adapter: VMAdapter; req: FrogBotRequest; vm: VM }> {
  const adapter = requireAdapter(frogbot);
  const id = requireID(args.id);
  const req = await resolveRequest(frogbot, args);

  if (args.overrideAccess === false && !req.user) throw new Forbidden(req.t);

  const vm = await findRecord(req, id);

  if (args.overrideAccess === false) await checkVMAccess({ adapter, kind, req, vm });

  return { adapter, req, vm };
}

async function adopt({
  adapter,
  vm,
}: {
  adapter: VMAdapter;
  vm: VM;
}): Promise<{ binding: VM['binding'] }> {
  const labels = vmLabels(vm.id);

  if (adapter.lookup) {
    const found = await adapter.lookup({ vmId: vm.id, labels });

    return { binding: found?.binding ?? null };
  }

  return adapter.create({ vmId: vm.id, labels, machine: specOf(vm.machine) });
}

/**
 * Makes the VM's machine and saves its binding and state. After a failed `create`, it adopts what `lookup` finds,
 * or repeats an adapter's idempotent `create`; when that also fails, the VM is saved as `failed`.
 */
export async function provision({
  adapter,
  fresh,
  req,
  vm,
}: {
  adapter: VMAdapter;
  fresh: boolean;
  req: FrogBotRequest;
  vm: VM;
}): Promise<VM> {
  let binding = fresh
    ? null
    : (await adapter.lookup?.({ vmId: vm.id, labels: vmLabels(vm.id) }))?.binding;

  if (!binding && vm.branchOf) {
    const stateReason = `Its copy of VM '${vm.branchOf}' was interrupted, and no machine was found. The original is unchanged`;

    await updateRecord(req, vm.id, { state: 'failed', stateReason });

    throw frogbotError('vm.failed', stateReason);
  }

  if (!binding) {
    try {
      binding = (
        await adapter.create({ vmId: vm.id, labels: vmLabels(vm.id), machine: specOf(vm.machine) })
      ).binding;
    } catch (error) {
      binding = await adopt({ adapter, vm }).then(
        (found) => found.binding,
        () => null,
      );

      if (!binding) {
        await updateRecord(req, vm.id, {
          state: 'failed',
          stateReason: error instanceof Error ? error.message : String(error),
        });

        throw error;
      }
    }
  }

  return refresh({ adapter, req, vm: { ...vm, binding } });
}

const provisioning = new Map<string, Promise<VM>>();

/** Runs `attempt` as the VM's one provisioning attempt, so other calls on the VM wait for it instead of making another machine. */
export async function track(vmId: string, attempt: Promise<VM>): Promise<VM> {
  provisioning.set(vmId, attempt);

  try {
    return await attempt;
  } finally {
    if (provisioning.get(vmId) === attempt) provisioning.delete(vmId);
  }
}

/** The VM as saved after its running provisioning attempt, if one is running. */
export async function settled({ req, vm }: { req: FrogBotRequest; vm: VM }): Promise<VM> {
  const running = provisioning.get(vm.id);

  if (!running) return vm;

  await running.catch(() => undefined);

  return findRecord(req, vm.id);
}

/**
 * The VM's machine. A call waits for a provisioning attempt that is still running. Only a write makes the machine,
 * and only for a `provisioning` VM whose earlier attempt never saved a binding; a `failed` VM is refused.
 */
export async function bound({
  adapter,
  kind,
  req,
  vm,
}: {
  adapter: VMAdapter;
  kind: VMOperationKind;
  req: FrogBotRequest;
  vm: VM;
}): Promise<{ ref: VMRef; vm: VM }> {
  let current = vm.binding ? vm : await settled({ req, vm });

  if (!current.binding) {
    if (current.state === 'failed') {
      throw frogbotError(
        'vm.failed',
        `VM '${vm.id}' failed${current.stateReason ? `: ${current.stateReason}` : ''}. Delete it and create a new one.`,
      );
    }

    if (current.state !== 'provisioning') {
      throw frogbotError('vm.malformed', `VM '${vm.id}' is ${current.state} but has no binding.`);
    }

    if (kind === 'read') {
      throw frogbotError('vm.provisioning', `VM '${vm.id}' has no machine yet.`);
    }

    current = await track(
      vm.id,
      provisioning.get(vm.id) ?? provision({ adapter, fresh: false, req, vm: current }),
    );
  }

  if (!current.binding) {
    throw frogbotError('vm.malformed', `The '${adapter.name}' VM adapter returned no binding.`);
  }

  return { ref: { vmId: current.id, binding: current.binding }, vm: current };
}

/**
 * The VM with its machine's binding, asking the adapter when none is saved, as after a `create` whose answer was lost.
 * It never makes a machine, and leaves a `create` that is still running to save its own.
 */
export async function findMachine({ adapter, vm }: { adapter: VMAdapter; vm: VM }): Promise<VM> {
  if (vm.binding || !adapter.lookup) return vm;

  const machine = await adapter.lookup({ vmId: vm.id, labels: vmLabels(vm.id) });

  return machine && !provisioning.has(vm.id) ? { ...vm, binding: machine.binding } : vm;
}

/** Asks the adapter for the machine's state and saves it, with the binding when it is new. */
export async function refresh({
  adapter,
  req,
  vm,
}: {
  adapter: VMAdapter;
  req: FrogBotRequest;
  vm: VM;
}): Promise<VM> {
  if (!vm.binding) return vm;

  const { reason, state } = await adapter.inspect({ vmId: vm.id, binding: vm.binding });

  return updateRecord(req, vm.id, {
    binding: vm.binding,
    state,
    stateReason: reason ?? null,
    ...(state === 'running' ? { unsaved: null } : {}),
  });
}
