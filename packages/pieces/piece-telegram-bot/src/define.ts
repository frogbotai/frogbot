import { createPieceHelpers, type PieceActionDefinition } from 'frogbot/pieces';
import type { z } from 'zod';

import { type TelegramBotClient, telegramValue } from './client.js';
import type { TelegramBotOptions } from './config.js';
import { response } from './schemas.js';

export const { defineAction, defineAppTrigger, defineCustomApiCall } = createPieceHelpers<
  TelegramBotClient,
  TelegramBotOptions
>();

type TelegramAction<TInput extends z.ZodType<Record<string, unknown>>> = PieceActionDefinition<
  TInput,
  typeof response,
  Record<string, never>,
  TelegramBotClient
>;

export function telegramAction<
  const TSlug extends string,
  TInput extends z.ZodType<Record<string, unknown>>,
>({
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
    async run({ client, input, signal }) {
      return response.parse(await client.call(method, telegramValue(input), signal));
    },
  });
}
