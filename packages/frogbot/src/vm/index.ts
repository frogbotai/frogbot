import { randomUUID } from 'node:crypto';

import type { Where } from 'payload';

import { frogbotError } from '../errors/catalog.js';
import type { FrogBot } from '../frogbot.js';
import { checkVMAccess, userKey } from './access.js';
import { closeVMDriver } from './drivers.js';
import { createVMDriverAPI } from './operations.js';
import { createRecord, deleteRecord, findRecords, refKey, updateRecord } from './records.js';
import {
  bound,
  loadVM,
  provision,
  refresh,
  requireAdapter,
  requireCapability,
  resolveCreator,
  resolveRequest,
  vmLabels,
} from './run.js';
import type { FrogBotVM, VMContextRef, VMCredentials } from './types.js';

export const MAX_FIND_LIMIT = 100;

function contextKeys(refs: VMContextRef[] | undefined): string[] {
  if (refs === undefined) return [];

  if (!Array.isArray(refs)) throw frogbotError('vm.invalid', '`contextRefs` must be an array.');

  return refs.map(refKey);
}

function credentialsOf(value: VMCredentials | undefined): VMCredentials {
  if (value === undefined) return {};

  const valid =
    typeof value === 'object' &&
    value !== null &&
    Object.values(value).every((each) => typeof each === 'string');

  if (!valid) throw frogbotError('vm.invalid', '`credentials` must map names to string values.');

  return value;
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
    async create({ contextRefs, environment, ...args }) {
      const { adapter, req } = await resolveCreator(frogbot, args);

      if (environment !== undefined && typeof environment !== 'string') {
        throw frogbotError('vm.invalid', '`environment` must be a string.');
      }

      const owner = userKey(req.user);

      const vm = await createRecord(req, {
        id: randomUUID(),
        ...(owner ? { owner } : {}),
        contextRefs: contextKeys(contextRefs),
        ...(environment ? { environment } : {}),
        adapter: adapter.name,
      });

      return provision({ adapter, fresh: true, req, vm });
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

      const result = await findRecords(req, {
        limit: pageNumber(limit, 10, MAX_FIND_LIMIT, 'limit'),
        page: pageNumber(page, 1, Number.MAX_SAFE_INTEGER, 'page'),
        ...(where.length ? { where: { and: where } } : {}),
      });

      if (!checked) return result;

      const allowed = await Promise.all(
        result.docs.map((vm) =>
          checkVMAccess({ adapter, kind: 'read', req, vm }).then(
            () => true,
            () => false,
          ),
        ),
      );

      return { ...result, docs: result.docs.filter((_, index) => allowed[index]) };
    },
    async inspect(args) {
      const loaded = await loadVM({ args, frogbot, kind: 'read' });

      return refresh(loaded);
    },
    async start({ branchable, credentials, ...args }) {
      const values = credentialsOf(credentials);
      const loaded = await loadVM({ args, frogbot, kind: 'write' });
      const { ref, vm } = await bound(loaded);

      await loaded.adapter.start({
        ...ref,
        ...(branchable === undefined ? {} : { branchable }),
        credentials: values,
      });

      return refresh({ ...loaded, vm });
    },
    async stop(args) {
      const loaded = await loadVM({ args, frogbot, kind: 'write' });
      const { ref, vm } = await bound(loaded);

      await loaded.adapter.stop(ref);

      return refresh({ ...loaded, vm });
    },
    async pause(args) {
      requireCapability(requireAdapter(frogbot), 'pause');

      const loaded = await loadVM({ args, frogbot, kind: 'write' });
      const { ref, vm } = await bound(loaded);

      await loaded.adapter.pause?.(ref);

      return refresh({ ...loaded, vm });
    },
    async resume({ credentials, ...args }) {
      requireCapability(requireAdapter(frogbot), 'pause');

      const values = credentialsOf(credentials);
      const loaded = await loadVM({ args, frogbot, kind: 'write' });
      const { ref, vm } = await bound(loaded);

      await loaded.adapter.resume?.({ ...ref, credentials: values });

      return refresh({ ...loaded, vm });
    },
    async branch({ contextRefs, ...args }) {
      requireCapability(requireAdapter(frogbot), 'branch');

      const loaded = await loadVM({ args, frogbot, kind: 'write' });
      const { adapter, req } = await resolveCreator(frogbot, { ...args, req: loaded.req });
      const { ref } = await bound(loaded);
      const owner = userKey(req.user);

      const copy = await createRecord(req, {
        id: randomUUID(),
        ...(owner ? { owner } : {}),
        contextRefs:
          contextRefs === undefined ? loaded.vm.contextRefs.map(refKey) : contextKeys(contextRefs),
        ...(loaded.vm.environment ? { environment: loaded.vm.environment } : {}),
        adapter: adapter.name,
      });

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
    },
    async delete(args) {
      const { adapter, req, vm } = await loadVM({ args, frogbot, kind: 'write' });

      const binding =
        vm.binding ??
        (await adapter.lookup?.({ vmId: vm.id, labels: vmLabels(vm.id) }))?.binding ??
        null;

      await closeVMDriver(frogbot, vm.id);
      await adapter.destroy({ vmId: vm.id, binding });
      await deleteRecord(req, vm.id);
    },
    ...createVMDriverAPI(frogbot),
  };
}
