import type { DocID, FrogBotRequest } from 'frogbot';
import { addDataAndFileToRequest, isFrogBotError, problemResponse } from 'frogbot';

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
  if (
    !isRecord(value) ||
    (value.kind !== 'file' && value.kind !== 'folder' && value.kind !== 'artifact')
  ) {
    return undefined;
  }

  return isDocID(value.id) ? { kind: value.kind, id: value.id } : undefined;
}

/** Up to 500 items, each `{ kind, id }`, or undefined when any is malformed. */
export function asItems(value: unknown): DriveItem[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > 500) return undefined;

  const items = value.map(asItem);

  return items.every((item) => item !== undefined) ? items : undefined;
}

export async function readBody(req: FrogBotRequest): Promise<Record<string, unknown>> {
  await addDataAndFileToRequest(req);

  return isRecord(req.data) ? req.data : {};
}

function statusOf(error: unknown): number | undefined {
  return isRecord(error) && typeof error.status === 'number' ? error.status : undefined;
}

/**
 * Answers a failed Drive request as a Problem. Payload's own 403 and 404 become Drive's codes, so
 * a person can't tell an item they may not see from one that doesn't exist.
 */
export function failure(req: FrogBotRequest, error: unknown): Response {
  if (isFrogBotError(error)) return problemResponse(error, { req });

  const status = statusOf(error);

  if (status === 404) return problemResponse(driveError('drive.not-found'), { req });

  if (status === 403) return problemResponse(driveError('drive.forbidden'), { req });

  return problemResponse(error, { req });
}

export function requireUser(req: FrogBotRequest): void {
  if (!req.user) throw driveError('drive.signed-out');
}
