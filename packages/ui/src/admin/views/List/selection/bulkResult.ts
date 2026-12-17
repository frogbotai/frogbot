/** What one bulk REST request changed, read from Payload's `{ docs, errors }` body or a FrogBot `Problem`. */
export type BulkResult = {
  /** IDs of the records the server changed. */
  changedIDs: (number | string)[];
  /** IDs the server names as not changed. */
  failedIDs: (number | string)[];
  /** Whether anything went wrong: an error status or any per-record error. */
  failed: boolean;
  /** Each distinct reason the server gave: its summary first, then each record's error. */
  reasons: string[];
};

type ID = number | string;

/**
 * Reads a bulk update or delete response. `docs` counts only when it is an array of records,
 * because a `Problem` uses `docs` for its documentation link.
 */
export function readBulkResult(status: number, body: unknown): BulkResult {
  const json = isRecord(body) ? body : {};
  const docs = Array.isArray(json.docs) ? json.docs : [];
  const errors = Array.isArray(json.errors) ? json.errors : [];

  const changedIDs = docs.map((doc) => (isRecord(doc) ? doc.id : undefined)).filter(isID);
  const failedIDs = errors.map((error) => (isRecord(error) ? error.id : undefined)).filter(isID);

  const messages = errors.map((error) => (isRecord(error) ? error.message : undefined));
  const reasons = [...new Set([json.message, json.detail, ...messages].filter(isText))];
  const failed = status >= 400 || errors.length > 0;

  return { changedIDs, failedIDs, failed, reasons: failed ? reasons : [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isID(value: unknown): value is ID {
  return typeof value === 'string' || typeof value === 'number';
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}
