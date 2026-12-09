import { readdirSync } from 'node:fs';

import { z } from 'zod';

import { pieceFactoryDefinition } from '../../../../packages/frogbot/src/pieces/definePiece.js';
import type { PieceActionDefinition } from '../../../../packages/frogbot/src/pieces/types.js';
import type {
  ToolLabel,
  ToolSummary,
  ToolSummaryCall,
} from '../../../../packages/frogbot/src/tools/types.js';

type Summarize = Extract<ToolSummary, (...args: never[]) => string>;

type I18nClient = Parameters<Summarize>[0]['i18n'];

type JsonSchema = {
  type?: string | string[];
  format?: string;
  enum?: unknown[];
  const?: unknown;
  items?: JsonSchema;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  allOf?: JsonSchema[];
};

export type ActionSummaryRow = {
  piece: string;
  action: string;
  label: string | undefined;
  hasSummary: boolean;
  one: string | undefined;
  three: string | undefined;
  required: string | undefined;
  blank: string | undefined;
};

type SampleMode = { full: boolean; blank?: boolean };

const pieceModules = import.meta.glob<Record<string, unknown>>(
  '../../../../packages/pieces/*/src/index.ts',
);

const i18n = { language: 'en', fallbackLanguage: 'en', t: (key: string) => key } as I18nClient;

export const piecesDir = 'packages/pieces';

export function pieceDirs(): string[] {
  return readdirSync(piecesDir).filter((dir) => dir.startsWith('piece-'));
}

function sample(schema: JsonSchema, key: string, mode: SampleMode): unknown {
  const choice = schema.anyOf ?? schema.oneOf;

  if (choice) {
    return sample(choice.find(({ type }) => type !== 'null') ?? choice[0], key, mode);
  }

  if (schema.allOf?.length) return sample(schema.allOf[0], key, mode);
  if (schema.const !== undefined) return schema.const;
  if (schema.enum) return schema.enum[0];

  const type = Array.isArray(schema.type)
    ? schema.type.find((item) => item !== 'null')
    : schema.type;

  switch (type) {
    case 'string':
      if (schema.format === 'uri') return `https://u:pw@example.com/${key}?token=secret#frag`;
      if (schema.format === 'email') return 'person@example.com';
      if (schema.format === 'date-time') return '2026-01-02T03:04:05Z';
      if (schema.format === 'date') return '2026-01-02';

      return mode.blank ? '   ' : key;
    case 'number':
    case 'integer':
      return 2;
    case 'boolean':
      return true;
    case 'array':
      return schema.items ? [sample(schema.items, key, mode)] : [];
    case 'object':
    case undefined:
      if (!schema.properties) return type === 'object' ? {} : key;

      return Object.fromEntries(
        Object.entries(schema.properties)
          .filter(([name]) => mode.full || schema.required?.includes(name))
          .map(([name, child]) => [name, sample(child, name, mode)]),
      );
    default:
      return key;
  }
}

/** A sample call for an action: every field (`full`) or only the required ones, with plain text fields left blank when `blank`. */
export function sampleInput(input: z.ZodType, full: boolean, blank = false): unknown {
  const schema = z.toJSONSchema(input, { io: 'input', unrepresentable: 'any' }) as JsonSchema;

  return sample(schema, 'value', { full, blank });
}

function translate(label: ToolLabel): string {
  if (typeof label === 'function') return label({ i18n, t: i18n.t });

  return typeof label === 'string' ? label : (label.en ?? '');
}

function words(action: PieceActionDefinition, calls: ToolSummaryCall[]): string | undefined {
  const { summary } = action;

  if (summary === undefined) return undefined;

  return typeof summary === 'function' ? summary({ calls, i18n, t: i18n.t }) : translate(summary);
}

/** Each action of every piece factory in `dir`, with its summary of one, three, a minimal and a blank-text call. */
export async function pieceSummaryRows(dir: string): Promise<ActionSummaryRow[]> {
  const load = pieceModules[`../../../../${piecesDir}/${dir}/src/index.ts`];

  if (!load) throw new Error(`${dir} has no src/index.ts to load.`);

  const pieceModule = await load();
  const rows: ActionSummaryRow[] = [];
  let factories = 0;

  for (const [name, value] of Object.entries(pieceModule)) {
    if (typeof value !== 'function') continue;

    let definition;

    try {
      definition = pieceFactoryDefinition(value);
    } catch (error) {
      if (/^create[A-Z]/.test(name)) {
        throw new Error(`${dir}: ${name} isn't a piece factory.`, { cause: error });
      }

      continue;
    }

    factories++;

    for (const action of definition.actions as PieceActionDefinition[]) {
      const full = { input: sampleInput(action.input, true) };
      const label = action.label === undefined ? undefined : translate(action.label);

      rows.push({
        piece: definition.slug,
        action: action.slug,
        label,
        hasSummary: action.summary !== undefined,
        one: words(action, [full]),
        three: words(action, [full, full, full]),
        required: words(action, [{ input: sampleInput(action.input, false) }]),
        blank: words(action, [{ input: sampleInput(action.input, true, true) }]),
      });
    }
  }

  if (factories === 0) throw new Error(`${dir} exports no piece factory.`);

  return rows;
}
