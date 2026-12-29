import { NotFound, type Payload, type PayloadRequest, type Where } from 'payload';

import { frogbotError } from '../errors/catalog.js';
import { toPayloadRequest } from '../seams/request.js';
import type { FrogBotRequest } from '../types/request.js';
import { VM_STATES, VMS_SLUG } from './collection.js';
import type { UnsavedWork, VM, VMBinding, VMContextRef, VMMachine, VMState } from './types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function splitKey(key: string): { collection: string; id: string } {
  const at = key.indexOf(':');

  return { collection: key.slice(0, at), id: key.slice(at + 1) };
}

/** `collection:id`, the stored form of an owner or a context reference. */
export function refKey({ collection, id }: VMContextRef): string {
  if (typeof collection !== 'string' || !collection || collection.includes(':')) {
    throw frogbotError('vm.invalid', 'A context reference needs a collection slug.');
  }

  if ((typeof id !== 'string' || !id) && (typeof id !== 'number' || !Number.isFinite(id))) {
    throw frogbotError('vm.invalid', 'A context reference needs an id.');
  }

  return `${collection}:${String(id)}`;
}

function isState(value: unknown): value is VMState {
  return (VM_STATES as readonly unknown[]).includes(value);
}

/** Checks a stored `vms` row. */
export function toVM(value: unknown): VM {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    !isState(value.state) ||
    typeof value.createdAt !== 'string' ||
    typeof value.updatedAt !== 'string'
  ) {
    throw frogbotError('vm.malformed', 'A stored VM is malformed.');
  }

  const refs = Array.isArray(value.contextRefs) ? value.contextRefs : [];

  return {
    id: value.id,
    owner: typeof value.owner === 'string' && value.owner ? splitKey(value.owner) : null,
    contextRefs: refs.filter((ref): ref is string => typeof ref === 'string').map(splitKey),
    environment: typeof value.environment === 'string' ? value.environment : null,
    machine: isRecord(value.machine) ? value.machine : {},
    branchOf: typeof value.branchOf === 'string' ? value.branchOf : null,
    binding: isRecord(value.binding) ? value.binding : null,
    state: value.state,
    stateReason: typeof value.stateReason === 'string' ? value.stateReason : null,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}

function payloadOf(req: FrogBotRequest): { payload: Payload; req: PayloadRequest } {
  const payloadReq = toPayloadRequest(req);

  return { payload: payloadReq.payload, req: payloadReq };
}

function notFound(id: string): Error {
  return frogbotError('vm.not-found', `VM '${id}' was not found.`);
}

export async function createRecord(
  req: FrogBotRequest,
  data: {
    id: string;
    owner?: string;
    contextRefs: string[];
    environment?: string;
    machine: VMMachine;
    branchOf?: string;
  },
): Promise<VM> {
  const { payload, req: payloadReq } = payloadOf(req);

  const doc = await payload.create({
    collection: VMS_SLUG,
    data: { ...data, state: 'provisioning' },
    depth: 0,
    overrideAccess: true,
    req: payloadReq,
  });

  return toVM(doc);
}

async function findDoc(req: FrogBotRequest, id: string): Promise<unknown> {
  const { payload, req: payloadReq } = payloadOf(req);

  const { docs } = await payload.find({
    collection: VMS_SLUG,
    where: { id: { equals: id } },
    depth: 0,
    limit: 1,
    pagination: false,
    overrideAccess: true,
    req: payloadReq,
  });

  if (!docs[0]) throw notFound(id);

  return docs[0];
}

export async function findRecord(req: FrogBotRequest, id: string): Promise<VM> {
  return toVM(await findDoc(req, id));
}

/** What deleting the VM would lose, as noted when it stopped, or `null` when nothing was noted or it ran since. */
export async function findUnsaved(req: FrogBotRequest, id: string): Promise<UnsavedWork | null> {
  const doc = await findDoc(req, id);
  const unsaved = isRecord(doc) ? doc.unsaved : undefined;

  return isRecord(unsaved) &&
    typeof unsaved.files === 'number' &&
    typeof unsaved.commits === 'number'
    ? { files: unsaved.files, commits: unsaved.commits }
    : null;
}

export async function findRecords(
  req: FrogBotRequest,
  { limit, page, where }: { limit: number; page: number; where?: Where },
): Promise<{ docs: VM[]; hasNextPage: boolean }> {
  const { payload, req: payloadReq } = payloadOf(req);

  const result = await payload.find({
    collection: VMS_SLUG,
    ...(where ? { where } : {}),
    depth: 0,
    limit,
    page,
    sort: ['-createdAt', 'id'],
    overrideAccess: true,
    req: payloadReq,
  });

  return { docs: result.docs.map(toVM), hasNextPage: result.hasNextPage };
}

export async function updateRecord(
  req: FrogBotRequest,
  id: string,
  data: {
    binding?: VMBinding;
    machine?: VMMachine;
    state?: VMState;
    stateReason?: string | null;
    unsaved?: UnsavedWork | null;
  },
): Promise<VM> {
  const { payload, req: payloadReq } = payloadOf(req);

  const doc = await payload
    .update({
      collection: VMS_SLUG,
      id,
      data,
      depth: 0,
      overrideAccess: true,
      req: payloadReq,
    })
    .catch((error: unknown) => {
      throw error instanceof NotFound ? notFound(id) : error;
    });

  return toVM(doc);
}

export async function deleteRecord(req: FrogBotRequest, id: string): Promise<void> {
  const { payload, req: payloadReq } = payloadOf(req);

  await payload.delete({
    collection: VMS_SLUG,
    id,
    depth: 0,
    overrideAccess: true,
    req: payloadReq,
  });
}
