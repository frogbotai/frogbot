import { randomUUID } from 'node:crypto';

import type { Where } from 'payload';

import { frogbotError } from '../errors/catalog.js';
import { isFrogBotError } from '../errors/isFrogBotError.js';
import type { FrogBot } from '../frogbot.js';
import { checkVMAccess, userKey } from './access.js';
import { closeVMDriver } from './drivers.js';
import {
  checkNetwork,
  credentialsOf,
  machineOf,
  requireCredentialPorts,
  requireEnforceable,
  requireHiddenCredentials,
  specOf,
} from './machine.js';
import { createVMDriverAPI } from './operations.js';
import {
  createRecord,
  deleteRecord,
  findRecord,
  findRecords,
  refKey,
  updateRecord,
} from './records.js';
import {
  bound,
  findMachine,
  loadVM,
  provision,
  refresh,
  requireAdapter,
  requireCapability,
  resolveCreator,
  resolveRequest,
  settled,
  track,
  vmLabels,
} from './run.js';
import type { FrogBotVM, VM, VMContextRef } from './types.js';

export const MAX_FIND_LIMIT = 100;

const START_WAIT_MS = 60_000;

function contextKeys(refs: VMContextRef[] | undefined): string[] {
  if (refs === undefined) return [];

  if (!Array.isArray(refs)) throw frogbotError('vm.invalid', '`contextRefs` must be an array.');

  return refs.map(refKey);
}

function pageNumber(value: unknown, fallback: number, max: number, name: string): number {
  if (value === undefined) return fallback;

  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > max) {
    throw frogbotError('vm.invalid', `VM \`${name}\` must be a whole number from 1 to ${max}.`);
  }

  return value;
}

/** Builds `frogbot.vm`. Every call loads the VM and checks access before the adapter runs. */
export function createVM(frogbot: FrogBot): FrogBotVM {
  return {
    async create({ contextRefs, environment, machine: asked, ...args }) {
      const { adapter, req } = await resolveCreator(frogbot, args);

      if (environment !== undefined && (typeof environment !== 'string' || !environment)) {
        throw frogbotError('vm.invalid', '`environment` must be a name.');
      }

      if (environment !== undefined && asked !== undefined) {
        throw frogbotError('vm.invalid', 'Pass `environment` or `machine`, not both.');
      }

      if (environment !== undefined && !adapter.machineFor) {
        throw frogbotError(
          'vm.invalid',
          `Nothing in the app defines environments, so there is no '${environment}': the VM adapter has no \`machineFor\`.`,
        );
      }

      const resolved =
        environment === undefined ? asked : await adapter.machineFor?.({ environment, req });

      if (environment !== undefined && resolved === undefined) {
        throw frogbotError('vm.invalid', `No machine was found for environment '${environment}'.`);
      }

      const machine = machineOf(resolved);

      requireHiddenCredentials(adapter, machine);
      requireCredentialPorts(adapter, machine);
      requireEnforceable(adapter, specOf(machine).network);

      const owner = userKey(req.user);

      const vm = await createRecord(req, {
        id: randomUUID(),
        ...(owner ? { owner } : {}),
        contextRefs: contextKeys(contextRefs),
        ...(environment ? { environment } : {}),
        machine,
      });

      return track(vm.id, provision({ adapter, fresh: true, req, vm }));
    },
    async get(args) {
      return (await loadVM({ args, frogbot, kind: 'read' })).vm;
    },
    async find({ contextRef, limit, page, ...args }) {
      const adapter = requireAdapter(frogbot);
      const req = await resolveRequest(frogbot, args);
      const checked = args.overrideAccess === false;
      const owner = userKey(req.user);

      if (checked && !owner) return { docs: [], hasNextPage: false };

      const where: Where[] = [
        ...(contextRef ? [{ contextRefs: { equals: refKey(contextRef) } }] : []),
        ...(checked && !adapter.access?.read ? [{ owner: { equals: owner } }] : []),
      ];

      const size = pageNumber(limit, 10, MAX_FIND_LIMIT, 'limit');
      const number = pageNumber(page, 1, Number.MAX_SAFE_INTEGER, 'page');
      const query = where.length ? { where: { and: where } } : {};

      if (!checked || !adapter.access?.read) {
        return findRecords(req, { limit: size, page: number, ...query });
      }

      const skip = (number - 1) * size;
      const allowed: VM[] = [];

      for (let batch = 1; allowed.length <= skip + size; batch += 1) {
        const result = await findRecords(req, { limit: MAX_FIND_LIMIT, page: batch, ...query });
        const readable = await Promise.all(
          result.docs.map((vm) =>
            checkVMAccess({ adapter, kind: 'read', req, vm }).then(
              () => true,
              () => false,
            ),
          ),
        );

        allowed.push(...result.docs.filter((_, index) => readable[index]));

        if (!result.hasNextPage) break;
      }

      return { docs: allowed.slice(skip, skip + size), hasNextPage: allowed.length > skip + size };
    },
    async inspect(args) {
      const loaded = await loadVM({ args, frogbot, kind: 'read' });

      return refresh({ ...loaded, vm: await findMachine(loaded) });
    },
    async start({ branchable, credentials, network, ...args }) {
      if (network !== undefined) {
        checkNetwork(network, 'network');
        requireEnforceable(requireAdapter(frogbot), network);
      }

      const loaded = await loadVM({ args, frogbot, kind: 'write' });
      const values = credentialsOf(credentials, loaded.vm.machine);

      const run = async ({ signal }: { signal: AbortSignal }) => {
        const saved = await findRecord(loaded.req, loaded.vm.id);

        if (
          saved.binding &&
          saved.state === 'failed' &&
          (loaded.vm.state !== 'failed' || saved.updatedAt !== loaded.vm.updatedAt)
        ) {
          throw frogbotError('vm.start-failed', {
            detail: saved.stateReason ?? 'The previous start failed.',
            data: { vmId: saved.id },
          });
        }

        if (network !== undefined) specOf({ ...saved.machine, network });

        const { ref, vm } = await bound({ ...loaded, kind: 'write', vm: saved });
        const machine = network === undefined ? vm.machine : { ...vm.machine, network };

        await loaded.adapter.start({
          ...ref,
          signal,
          ...(branchable === undefined ? {} : { branchable }),
          credentials: values,
          machine: specOf(vm.machine),
          ...(network === undefined ? {} : { network: specOf(machine).network }),
        });

        signal.throwIfAborted();
        if (network !== undefined) await updateRecord(loaded.req, vm.id, { machine });

        return refresh({ ...loaded, vm });
      };

      return frogbot.kv
        .lock('vm:start:' + loaded.vm.id, 30_000, run, { wait: START_WAIT_MS })
        .catch((error: unknown) => {
          throw isFrogBotError(error, 'kv.lock-held')
            ? frogbotError('vm.busy', `VM '${loaded.vm.id}' is still running an earlier start.`)
            : error;
        });
    },
    async stop(args) {
      const loaded = await loadVM({ args, frogbot, kind: 'write' });
      const { ref, vm } = await bound({ ...loaded, kind: 'write' });

      await loaded.adapter.stop(ref);

      return refresh({ ...loaded, vm });
    },
    async pause(args) {
      requireCapability(requireAdapter(frogbot), 'pause');

      const loaded = await loadVM({ args, frogbot, kind: 'write' });
      const { ref, vm } = await bound({ ...loaded, kind: 'write' });

      await loaded.adapter.pause?.(ref);

      return refresh({ ...loaded, vm });
    },
    async resume({ credentials, ...args }) {
      requireCapability(requireAdapter(frogbot), 'pause');

      const loaded = await loadVM({ args, frogbot, kind: 'write' });
      const values = credentialsOf(credentials, loaded.vm.machine);
      const { ref, vm } = await bound({ ...loaded, kind: 'write' });

      await loaded.adapter.resume?.({ ...ref, credentials: values });

      return refresh({ ...loaded, vm });
    },
    async branch({ contextRefs, ...args }) {
      requireCapability(requireAdapter(frogbot), 'branch');

      const loaded = await loadVM({ args, frogbot, kind: 'write' });
      const { adapter, req } = await resolveCreator(frogbot, { ...args, req: loaded.req });
      const { ref } = await bound({ ...loaded, kind: 'write' });
      const owner = userKey(req.user);

      const copy = await createRecord(req, {
        id: randomUUID(),
        ...(owner ? { owner } : {}),
        contextRefs:
          contextRefs === undefined ? loaded.vm.contextRefs.map(refKey) : contextKeys(contextRefs),
        ...(loaded.vm.environment ? { environment: loaded.vm.environment } : {}),
        machine: loaded.vm.machine,
        branchOf: loaded.vm.id,
      });

      const attempt = (async () => {
        try {
          const { binding } = await adapter.branch!({
            source: ref,
            vmId: copy.id,
            labels: vmLabels(copy.id),
          });

          return await refresh({ adapter, req, vm: { ...copy, binding } });
        } catch (error) {
          await updateRecord(req, copy.id, {
            state: 'failed',
            stateReason: error instanceof Error ? error.message : String(error),
          });

          throw error;
        }
      })();

      return track(copy.id, attempt);
    },
    async delete(args) {
      const loaded = await loadVM({ args, frogbot, kind: 'write' });
      const { adapter, req } = loaded;
      const { binding, id } = await findMachine({ adapter, vm: await settled(loaded) });

      await closeVMDriver(frogbot, id);
      await adapter.destroy({ vmId: id, binding });
      await deleteRecord(req, id);
    },
    ...createVMDriverAPI(frogbot),
  };
}
