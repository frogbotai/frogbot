import type { PieceActionDefinition, PieceRunArgs } from 'frogbot/pieces';
import { z } from 'zod';

import type { TelegramBotClient } from '../client.js';
import { defineAction } from '../define.js';
import { loadTelegramFile, telegramFile } from '../files.js';

export const jsonValue: z.ZodType<unknown> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonValue),
    z.record(z.string(), jsonValue),
  ]),
);

export const chatId = z.union([z.string(), z.number()]).meta({ label: 'Chat ID' });
export const messageId = z.number().int().meta({ label: 'Message ID' });
export const parseMode = z.enum(['MarkdownV2', 'HTML', 'None']).default('MarkdownV2');
export const replyMarkup = z.record(z.string(), jsonValue).optional();
export const mediaSource = z.union([z.string().min(1), telegramFile]);
export const response = z
  .object({
    ok: z.literal(true),
    result: z.unknown().optional(),
  })
  .passthrough();

type Input = Record<string, unknown>;

type TelegramAction<TInput extends z.ZodType<Input>> = PieceActionDefinition<
  TInput,
  typeof response,
  Record<string, never>,
  TelegramBotClient
>;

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

export function telegramAction<const TSlug extends string, TInput extends z.ZodType<Input>>({
  slug,
  label,
  summary,
  description,
  method,
  input,
}: {
  slug: TSlug;
  label: TelegramAction<TInput>['label'];
  summary: TelegramAction<TInput>['summary'];
  description: string;
  method: string;
  input: TInput;
}) {
  return defineAction({
    slug,
    label,
    summary,
    description,
    input,
    output: response,
    idempotent: false,
    async run({ client, input }) {
      return response.parse(await client.call(method, telegramValue(input)));
    },
  });
}

export async function callWithFile(
  client: TelegramBotClient,
  req: PieceRunArgs<Input, object, TelegramBotClient>['req'],
  method: string,
  body: Input,
  field: string,
  overrideAccess: boolean,
) {
  const source = body[field];

  if (typeof source === 'string') {
    return response.parse(await client.call(method, telegramValue(body)));
  }

  const file = await loadTelegramFile(req, telegramFile.parse(source), overrideAccess);
  const values = z
    .record(z.string(), jsonValue)
    .parse(telegramValue({ ...body, [field]: undefined }));

  const form = new FormData();

  Object.entries(values).forEach(([key, value]) => {
    const serialized = typeof value === 'object' ? JSON.stringify(value) : String(value);

    if (serialized !== undefined) form.set(key, serialized);
  });

  form.set(field, file.data, file.name);

  return response.parse(await client.call(method, form));
}

export const messageOptions = {
  messageThreadId: z.number().int().optional(),
  disableNotification: z.boolean().default(false),
  protectContent: z.boolean().default(false),
};

export const replyOptions = {
  ...messageOptions,
  replyToMessageId: z.number().int().optional(),
  replyMarkup,
};
