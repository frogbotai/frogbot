import { times } from 'frogbot/pieces';
import json2xml from 'json2xml';
import { z } from 'zod';

import { defineAction } from '../define.js';

const inputSchema = z.object({
  json: z.json().meta({ label: 'JSON' }),
  attributesKey: z
    .string()
    .optional()
    .meta({ label: 'Attribute field', description: "Field to add your tag's attributes" }),
  header: z.boolean().optional().meta({ label: 'Header', description: 'Add XML header' }),
});

export const convertJsonToXml = defineAction({
  slug: 'convertJsonToXml',
  summary: times('converted JSON to XML'),
  label: 'Convert JSON to XML',
  description: 'Convert JSON to XML.',
  input: inputSchema,
  output: z.string().meta({ label: 'XML' }),
  run({ input }) {
    const json = JSON.parse(JSON.stringify(input.json));

    return Promise.resolve(
      json2xml(json, {
        attributes_key: input.attributesKey || 'attr',
        header: input.header ?? false,
      }),
    );
  },
});
