import {
  addDataAndFileToRequest as addPayloadDataAndFileToRequest,
  addLocalesToRequestFromData as addPayloadLocalesToRequestFromData,
  headersWithCors as payloadHeadersWithCors,
  type PayloadRequest,
} from 'payload';

import { frogbotError } from '../errors/catalog.js';
import { toPayloadRequest } from '../seams/request.js';
import type { FrogBotRequest } from '../types/request.js';
import { isRecord } from './isRecord.js';

export function addDataAndFileToRequest(req: FrogBotRequest): Promise<void> {
  return addPayloadDataAndFileToRequest(toPayloadRequest(req));
}

export function addLocalesToRequestFromData(req: FrogBotRequest): void {
  addPayloadLocalesToRequestFromData(toPayloadRequest(req));
}

/** The request's JSON body as an object. Throws `request.invalid-json` for anything else. */
export async function readJSONObject(req: FrogBotRequest): Promise<Record<string, unknown>> {
  const body: unknown = await req.json?.().catch(() => undefined);

  if (!isRecord(body)) {
    throw frogbotError('request.invalid-json', 'Send a JSON object as the request body.');
  }

  return body;
}

export function headersWithCors({
  headers,
  req,
}: {
  headers: Headers;
  req: Partial<FrogBotRequest>;
}): Headers {
  return payloadHeadersWithCors({ headers, req: req as Partial<PayloadRequest> });
}
