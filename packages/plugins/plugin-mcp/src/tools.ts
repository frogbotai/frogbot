import { randomUUID } from 'node:crypto';

import type { MCPPluginConfig } from '@payloadcms/plugin-mcp';
import type { PieceAction, PieceInstance } from 'frogbot';
import { toProblem } from 'frogbot';
import type { AnyTool } from 'frogbot/internal';
import {
  attachRegisteredFrogBot,
  canUseTool,
  isClientTool,
  NOT_APPROVABLE,
  resolveToolApproval,
  sanitizeToolList,
  toApprovalStatus,
  toolErrorText,
} from 'frogbot/internal';

type PayloadTool = NonNullable<MCPPluginConfig['tools']>[string];

export type PayloadToolResponse = Awaited<ReturnType<PayloadTool['handler']>>;

export type McpTool = AnyTool | PieceAction | PieceInstance;

/** Payload's built-in collection tools: config key → MCP wire name. */
export const COLLECTION_TOOLS = {
  count: 'countDocuments',
  countVersions: 'countVersions',
  create: 'createDocuments',
  delete: 'deleteDocuments',
  duplicate: 'duplicateDocument',
  find: 'findDocuments',
  findDistinct: 'findDistinct',
  findVersionByID: 'findVersionByID',
  findVersions: 'findVersions',
  getCollectionSchema: 'getCollectionSchema',
  getUploadInstructions: 'getUploadInstructions',
  restoreVersion: 'restoreVersion',
  update: 'updateDocument',
} as const;

/** Payload's opt-in auth collection tools: config key → MCP wire name. */
export const AUTH_TOOLS = {
  auth: 'auth',
  forgotPassword: 'forgotPassword',
  login: 'login',
  resetPassword: 'resetPassword',
  unlock: 'unlock',
  verify: 'verify',
} as const;

/** MCP names Payload's plugin registers itself. Payload doesn't export them. */
export const RESERVED_TOOL_NAMES: ReadonlySet<string> = new Set([
  'getConfigInfo',
  ...Object.values(COLLECTION_TOOLS),
  ...Object.values(AUTH_TOOLS),
]);

export function toPayloadTools(tools: readonly McpTool[]): Record<string, PayloadTool> {
  let sanitized: AnyTool[];

  try {
    sanitized = sanitizeToolList(tools, 'mcpPlugin tools');
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(error.message.replace(/^\[frogbot\]/, '[plugin-mcp]'), { cause: error });
    }

    throw error;
  }

  const payloadTools: Record<string, PayloadTool> = {};

  for (const tool of sanitized) {
    if (isClientTool(tool)) {
      throw new Error(
        `[plugin-mcp] Tool '${tool.slug}' is a client tool, which can't run over MCP.`,
      );
    }

    if (RESERVED_TOOL_NAMES.has(tool.slug)) {
      throw new Error(`[plugin-mcp] Tool '${tool.slug}' has the name of a built-in MCP tool.`);
    }

    assertListableSchema(tool.slug, tool.inputSchema);

    const { execute, approval, slug } = tool;

    payloadTools[tool.slug] = {
      description: tool.description,
      input: tool.inputSchema,
      ...(tool.annotations === undefined ? {} : { annotations: tool.annotations }),
      ...(tool.access === undefined
        ? {}
        : {
            access: ({ req }) => {
              const frogbotReq = attachRegisteredFrogBot(req);

              return canUseTool({
                tool,
                req: frogbotReq,
                agent: { slug: 'mcp', runId: randomUUID() },
                logger: frogbotReq.frogbot.logger,
              });
            },
          }),
      handler: async ({ input, req, serverContext }) => {
        try {
          const frogbotReq = attachRegisteredFrogBot(req);
          const agent = { slug: 'mcp', runId: randomUUID() };

          const status = toApprovalStatus({
            ...(await resolveToolApproval({
              approval,
              input,
              req: frogbotReq,
              agent,
              tool: { slug },
              logger: frogbotReq.frogbot.logger,
            })),
            autoApprove: false,
            canAsk: false,
          });

          if (status.type === 'denied') {
            return { content: [{ type: 'text', text: NOT_APPROVABLE }], isError: true };
          }

          const result: unknown = await execute(input, {
            req: frogbotReq,
            agent,
            overrideAccess: false,
            abortSignal: serverContext.mcpReq.signal,
          });

          return toResponse(result);
        } catch (error) {
          return toErrorResponse(error);
        }
      },
    };
  }

  return payloadTools;
}

type JsonSchemaSource = {
  '~standard': {
    jsonSchema?: { input: (options: { target: 'draft-2020-12' }) => { type?: unknown } };
  };
};

function assertListableSchema(slug: string, schema: JsonSchemaSource): void {
  let type: unknown;

  try {
    type = schema['~standard'].jsonSchema?.input({ target: 'draft-2020-12' }).type;
  } catch (error) {
    throw new Error(
      `[plugin-mcp] Tool '${slug}' has an input schema MCP can't describe as JSON Schema: ${
        error instanceof Error ? error.message : String(error)
      }`,
      { cause: error },
    );
  }

  if (type !== undefined && type !== 'object') {
    throw new Error(
      `[plugin-mcp] Tool '${slug}' needs an object input schema, like z.object({...}).`,
    );
  }
}

export function toErrorResponse(error: unknown): PayloadToolResponse {
  const text = toolErrorText(error);
  const problem = toProblem(error, { debug: true });

  return {
    content: [{ type: 'text', text }],
    ...(problem.code === 'internal' ? {} : { structuredContent: { ...problem } }),
    isError: true,
  };
}

export function toResponse(result: unknown): PayloadToolResponse {
  if (typeof result === 'string') return { content: [{ type: 'text', text: result }] };

  const text = JSON.stringify(result ?? null) ?? 'null';
  const json: unknown = JSON.parse(text);

  if (typeof json === 'object' && json !== null && !Array.isArray(json)) {
    return {
      content: [{ type: 'text', text }],
      structuredContent: Object.fromEntries(Object.entries(json)),
    };
  }

  return { content: [{ type: 'text', text }] };
}
