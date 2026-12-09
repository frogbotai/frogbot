import { XMLParser } from 'fast-xml-parser';
import { z } from 'zod';

import { defineAction } from '../define.js';

const inputSchema = z.object({
  xml: z.string().meta({ label: 'XML', description: 'The XML string to convert' }),
  ignoreAttributes: z.boolean().default(false).meta({
    label: 'Ignore Attributes',
    description:
      'Ignore XML tag attributes during parsing. When unchecked, attributes are included with an "@_" prefix.',
  }),
});

export const convertXmlToJson = defineAction({
  slug: 'convertXmlToJson',
  summary: ({ calls }) =>
    calls.length === 1 ? 'converted XML to JSON' : `converted XML to JSON ${calls.length} times`,
  label: 'Convert XML to JSON',
  description: 'Convert XML to JSON.',
  input: inputSchema,
  output: z.json().meta({ label: 'JSON' }),
  run({ input }) {
    const parser = new XMLParser({
      ignoreAttributes: input.ignoreAttributes ?? false,
      ignoreDeclaration: true,
    });

    return Promise.resolve(parser.parse(input.xml));
  },
});
