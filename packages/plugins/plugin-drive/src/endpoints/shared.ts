import type { DocID, Endpoint, FrogBotRequest } from 'frogbot';
import {
  addDataAndFileToRequest,
  commitTransaction,
  initTransaction,
  isFrogBotError,
  killTransaction,
} from 'frogbot';

import { isDriveKind } from '../constants.js';
import { driveError } from '../errors.js';
import type { DriveItem } from '../types.js';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isDocID(value: unknown): value is DocID {
  return (
    (typeof value === 'string' && value.length > 0 && value.length <= 64) ||
    (typeof value === 'number' && Number.isSafeInteger(value))
  );
}

export function asItem(value: unknown): DriveItem | undefined {
  if (!isRecord(value) || !isDriveKind(value.kind)) return undefined;

  return isDocID(value.id) ? { kind: value.kind, id: value.id } : undefined;
}

/** Up to 500 items, each `{ kind, id }`, or undefined when any is malformed. */
export function asItems(value: unknown): DriveItem[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > 500) return undefined;

  const items = value.map(asItem);

  return items.every((item) => item !== undefined) ? items : undefined;
}

/** The folder a body field names, or null for the root. */
export function folderTarget(value: unknown, name: string): DocID | null {
  if (value === null || value === undefined) return null;

  if (!isDocID(value)) {
    throw driveError('drive.invalid', `\`${name}\` is a folder id, or null for the root.`);
  }

  return value;
}

async function readBody(req: FrogBotRequest): Promise<Record<string, unknown>> {
  await addDataAndFileToRequest(req);

  return isRecord(req.data) ? req.data : {};
}

function driveFailure(error: unknown): unknown {
  if (isFrogBotError(error) || !isRecord(error)) return error;

  if (error.status === 404) return driveError('drive.not-found');

  if (error.status === 403) return driveError('drive.forbidden');

  return error;
}

/**
 * A Drive endpoint: needs a signed-in user, reads the body, and runs in one transaction when asked.
 * Payload's own 403 and 404 become Drive's codes, so a person can't tell an item they may not see
 * from one that doesn't exist.
 */
export function driveEndpoint({
  path,
  method = 'post',
  transaction = false,
  run,
}: {
  path: string;
  method?: 'get' | 'post';
  transaction?: boolean;
  run: (req: FrogBotRequest, body: Record<string, unknown>) => Promise<Response> | Response;
}): Endpoint {
  return {
    path,
    method,
    handler: async (req) => {
      let started = false;

      try {
        if (!req.user) throw driveError('drive.signed-out');

        const body = await readBody(req);

        if (transaction) started = await initTransaction(req);

        const response = await run(req, body);

        if (started) await commitTransaction(req);

        return response;
      } catch (error) {
        if (started) await killTransaction(req);

        throw driveFailure(error);
      }
    },
  };
}
