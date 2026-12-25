import { z } from 'zod';

import { telegramBotAuth } from './config.js';

const telegramResponse = z
  .object({
    ok: z.boolean(),
    result: z.unknown().optional(),
    error_code: z.number().optional(),
    description: z.string().optional(),
  })
  .passthrough();

export type TelegramResponse = z.output<typeof telegramResponse>;

export class TelegramApiError extends Error {
  readonly code?: number;
  readonly description?: string;

  constructor({
    code,
    description,
    method,
  }: {
    code?: number;
    description?: string;
    method: string;
  }) {
    super(`Telegram API ${method} failed${code ? ` (${code})` : ''}: ${description}`);

    this.name = 'TelegramApiError';
    this.code = code;
    this.description = description;
  }
}

function snakeCase(value: string) {
  return value.replace(/[A-Z]/g, (character) => `_${character.toLowerCase()}`);
}

export function telegramValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(telegramValue);

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).flatMap(([key, child]) =>
        child === undefined || child === 'None' ? [] : [[snakeCase(key), telegramValue(child)]],
      ),
    );
  }

  return value;
}

export function createTelegramBotClient({ auth: value }: { auth: unknown }) {
  const auth = telegramBotAuth.parse(value);
  const apiUrl = (process.env.TELEGRAM_API_BASE_URL ?? 'https://api.telegram.org').replace(
    /\/+$/,
    '',
  );

  const baseUrl = `${apiUrl}/bot${auth.botToken}`;
  const basePath = new URL(apiUrl).pathname.replace(/\/+$/, '');

  return {
    apiUrl,
    authorize(url: URL) {
      url.pathname = `${basePath}/bot${auth.botToken}${url.pathname.slice(basePath.length)}`;
    },
    fileUrl(path: string) {
      return `${apiUrl}/file/bot${auth.botToken}/${path.replace(/^\/+/, '')}`;
    },
    async call(method: string, body?: unknown, signal?: AbortSignal): Promise<TelegramResponse> {
      const multipart = body instanceof FormData;
      const response = await fetch(`${baseUrl}/${method}`, {
        method: 'POST',
        headers: multipart ? undefined : { 'Content-Type': 'application/json' },
        body: multipart ? body : JSON.stringify(body ?? {}),
        signal,
      });

      const result = telegramResponse.parse(await response.json());

      if (!response.ok || !result.ok) {
        throw new TelegramApiError({
          method,
          code: result.error_code,
          description: result.description ?? response.statusText,
        });
      }

      return result;
    },
    async downloadFile(path: string, signal?: AbortSignal) {
      const response = await fetch(this.fileUrl(path), { signal });

      if (!response.ok) {
        throw new Error(
          `Telegram file download failed (${response.status}): ${response.statusText}`,
        );
      }

      return Buffer.from(await response.arrayBuffer()).toString('base64');
    },
  };
}

export type TelegramBotClient = ReturnType<typeof createTelegramBotClient>;
