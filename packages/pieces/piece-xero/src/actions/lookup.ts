import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { accountingRequest } from '../client.js';
import { apiDefaults, defineAction } from '../define.js';
import { tenant } from '../schemas.js';

const lookupInput = z.object({
  ...tenant,
  searchBy: z.string().min(1),
  value: z.string().min(1),
  page: z.number().int().positive().optional(),
});

export function lookupAction<const TSlug extends string>(
  slug: TSlug,
  label: string,
  noun: string,
  path: string,
  query: (
    value: z.output<typeof lookupInput>,
  ) => Record<string, boolean | number | string | undefined>,
) {
  return defineAction({
    ...apiDefaults,
    slug,
    label,
    summary: ({ calls }) =>
      calls.length === 1
        ? quoted(
            calls[0].input.value,
            (value) => `searched Xero ${noun} for ${value}`,
            `searched Xero ${noun}`,
          )
        : `searched Xero ${noun} ${calls.length} times`,
    description: label,
    input: lookupInput,
    idempotent: true,
    async run({ input, client, signal }) {
      return accountingRequest(client, {
        tenantId: input.tenantId,
        path,
        query: query(input),
        signal,
      });
    },
  });
}
