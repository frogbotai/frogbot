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
  summary: ({ calls }) =>
    calls.length === 1 ? 'converted JSON to XML' : `converted JSON to XML ${calls.length} times`,
  label: 'Convert JSON to XML',
  description: 'Convert JSON to XML.',
  input: inputSchema,
  output: z.string().meta({ label: 'XML' }),
  run({ input }) {
    const json = JSON.parse(JSON.stringify(input.json));
    const attributesKey = input.attributesKey ? input.attributesKey : 'attr';
    const header = input.header ? input.header : false;

    return Promise.resolve(json2xml(json, { attributes_key: attributesKey, header }));
  },
});
