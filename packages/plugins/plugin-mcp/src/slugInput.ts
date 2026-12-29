import { fromJsonSchema } from '@modelcontextprotocol/server';
import type { AuthorizedMCP } from '@payloadcms/plugin-mcp';

type McpItem = AuthorizedMCP['items'][number];

type CollectionTool = Extract<McpItem, { type: 'collectionTool' }>['tool'];

type StandardInput = Extract<NonNullable<CollectionTool['input']>, { '~standard': unknown }>;

const inputsWithSlug = new WeakMap<StandardInput, StandardInput>();

function addSlug(input: StandardInput): StandardInput {
  const schema = input['~standard'].jsonSchema.input({ target: 'draft-2020-12' });
  const properties = schema.properties as Record<string, unknown> | undefined;

  if (properties?.slug) return input;

  return fromJsonSchema({
    ...schema,
    type: 'object',
    properties: { ...properties, slug: { type: 'string', description: 'The target slug.' } },
    required: [...new Set(['slug', ...((schema.required as string[] | undefined) ?? [])])],
  });
}

/**
 * Gives a collection tool whose input lacks `slug`, such as `getUploadInstructions`, the input Payload
 * would build for it. Payload builds a new one on every request, and the MCP SDK's shared validator
 * keeps each one it compiles. Inputs written as plain JSON Schema still take that path. Delete this once
 * Payload adds `slug` a single time.
 */
export function withSlugInput(item: McpItem): McpItem {
  if (item.type !== 'collectionTool') return item;

  const { input } = item.tool;

  if (!input || !('~standard' in input)) return item;

  const ready = inputsWithSlug.get(input) ?? addSlug(input);

  inputsWithSlug.set(input, ready);

  return ready === input ? item : { ...item, tool: { ...item.tool, input: ready } };
}
