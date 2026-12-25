import type { FrogBotRequest } from 'frogbot';
import { pieceFileInput, readPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

import { type TelegramBotClient, telegramValue } from './client.js';
import { response } from './schemas.js';

export const mediaSource = z.union([z.string().min(1), pieceFileInput]);

async function loadTelegramFile(
  req: FrogBotRequest,
  value: z.output<typeof pieceFileInput>,
  overrideAccess: boolean,
) {
  const file = await readPieceFile(req, 'Telegram', { id: value.fileId, overrideAccess });

  return {
    data: new Blob([new Uint8Array(file.data)], { type: file.mimeType }),
    name: value.name ?? file.filename,
  };
}

export async function callWithFile({
  client,
  req,
  signal,
  overrideAccess,
  method,
  body,
  field,
}: {
  client: TelegramBotClient;
  req: FrogBotRequest;
  signal?: AbortSignal;
  overrideAccess: boolean;
  method: string;
  body: Record<string, unknown>;
  field: string;
}) {
  const source = body[field];

  if (typeof source === 'string') {
    return response.parse(await client.call(method, telegramValue(body), signal));
  }

  const file = await loadTelegramFile(req, pieceFileInput.parse(source), overrideAccess);
  const values = z
    .record(z.string(), z.json())
    .parse(telegramValue({ ...body, [field]: undefined }));

  const form = new FormData();

  Object.entries(values).forEach(([key, value]) => {
    form.set(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
  });

  form.set(field, file.data, file.name);

  return response.parse(await client.call(method, form, signal));
}
