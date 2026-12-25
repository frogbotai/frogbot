import type { AuthorizedMCP } from '@payloadcms/plugin-mcp';
import type { CollectionSlug, FrogBotRequest, Where } from 'frogbot';

import { type PayloadToolResponse, toErrorResponse, toResponse } from './tools.js';

type McpItem = AuthorizedMCP['items'][number];

type CollectionTool = Extract<McpItem, { type: 'collectionTool' }>['tool'];

type StandardInput = Extract<NonNullable<CollectionTool['input']>, { '~standard': unknown }>;

/**
 * Makes the built-in tools that write records follow the chat's record tools, so an agent's change
 * can be undone: a delete uses the trash where there is one, and a create or update saves a draft
 * unless it asks to publish, sets `deletedAt` to trash the record, or clears it with `trash: true` to
 * restore it.
 */
export function writeLikeChat(item: McpItem, req: FrogBotRequest): McpItem {
  if (item.type !== 'collectionTool') return item;

  const { collectionSlug: slug, configKey, tool } = item;

  if (configKey === 'delete') return { ...item, tool: deleteToTrash(tool, slug, req) };

  if (configKey === 'create' || configKey === 'update') {
    return { ...item, tool: { ...tool, input: draftByDefault(tool.input as StandardInput) } };
  }

  return item;
}

function deleteToTrash(tool: CollectionTool, slug: string, req: FrogBotRequest): CollectionTool {
  const trash = req.frogbot.collections[slug]?.config.trash === true;

  return {
    ...tool,
    description: `${tool.description} In a collection with trash, this moves them to the trash.`,
    ...(trash && { handler: ({ input }) => moveToTrash(slug, input, req) }),
  };
}

type DeleteInput = { id?: number | string; overrideLock?: boolean; where?: Where };

async function moveToTrash(
  collection: CollectionSlug,
  { id, overrideLock, where }: DeleteInput,
  req: FrogBotRequest,
): Promise<PayloadToolResponse> {
  const change = {
    collection,
    data: { deletedAt: new Date().toISOString() },
    depth: 0,
    overrideAccess: false,
    overrideLock,
    req,
  };

  try {
    if (id !== undefined) {
      const doc = await req.frogbot.update({ ...change, id });

      return { ...toResponse({ ids: [doc.id], errors: [] }), doc };
    }

    const { docs, errors } = await req.frogbot.update({ ...change, where: where as Where });

    const result = {
      ids: docs.map((doc) => doc.id),
      errors: errors.map((error) => ({ id: error.id, message: error.message })),
    };

    return { ...toResponse(result), doc: { docs, errors }, isError: errors.length > 0 };
  } catch (error) {
    return toErrorResponse(error);
  }
}

type WriteInput = {
  data?: Record<string, unknown>;
  documents?: { data?: Record<string, unknown> }[];
  draft?: boolean;
  publishAllLocales?: boolean;
  trash?: boolean;
  unpublishAllLocales?: boolean;
};

function changesWhatIsLive(input: WriteInput): boolean {
  const { documents = [input], publishAllLocales, trash, unpublishAllLocales } = input;

  return (
    publishAllLocales === true ||
    unpublishAllLocales === true ||
    documents.some(
      ({ data }) =>
        data?._status === 'published' ||
        Boolean(data?.deletedAt) ||
        (trash === true && data?.deletedAt === null),
    )
  );
}

function draftByDefault(input: StandardInput): StandardInput {
  const standard = input['~standard'];

  return {
    '~standard': {
      ...standard,
      jsonSchema: {
        ...standard.jsonSchema,
        input: (options) => {
          const schema = standard.jsonSchema.input(options);

          const draft = {
            type: 'boolean',
            default: true,
            description: 'Saves a draft (default). To publish, set _status to published in data.',
          };

          return { ...schema, properties: { ...(schema.properties as object), draft } };
        },
      },
      validate: async (value) => {
        const result = await standard.validate(value);

        if (result.issues) return result;

        const sent = value as WriteInput;
        const draft = sent.draft !== false && !changesWhatIsLive(sent);

        return { value: { ...(result.value as object), draft } };
      },
    },
  };
}
