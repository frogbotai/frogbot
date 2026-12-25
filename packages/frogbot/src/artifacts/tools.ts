import { isolateObjectProperty } from 'payload';
import { z } from 'zod';

import type { DocID } from '../collections/config/types.js';
import { frogbotError } from '../errors/catalog.js';
import { FrogBotError } from '../errors/FrogBotError.js';
import { asAttachedRequest, toPayloadRequest } from '../seams/request.js';
import type { AnyTool, ToolCtx } from '../tools/types.js';
import type { FrogBotRequest } from '../types/request.js';
import { ARTIFACT_AGENT_CONTEXT_KEY, CHAT_ARTIFACTS_SLUG } from './collection.js';
import { artifactIdOf } from './pointer.js';
import type { AnyArtifactKind, ArtifactConflict, ArtifactDocument, ArtifactKind } from './types.js';

export const ARTIFACT_TOOL_CARD = '@frogbotai/ui/chat/artifacts#ArtifactToolCard';
const ARTIFACT_CARD = ARTIFACT_TOOL_CARD;

export const ARTIFACT_TOOL_SLUGS = [
  'artifact_create',
  'artifact_list',
  'artifact_read',
  'artifact_write',
  'artifact_edit',
] as const;

/** What a successful artifact write returns: open it in the panel at this revision. */
export type ArtifactToolResult = {
  id: DocID;
  kind: string;
  title: string | null;
  revision: number;
};

/** Whether a kind's content is a string, so `artifact_edit` can find and replace in it. */
export function isTextKind(kind: AnyArtifactKind): boolean {
  return (kind.content as { def?: { type?: string } }).def?.type === 'string';
}

function chatOf(ctx: ToolCtx): DocID {
  const chatId = ctx.agent.chatId;

  if (chatId === undefined) {
    throw new Error('Artifacts live in a chat. This run has no chat, so it cannot use them.');
  }

  return chatId;
}

function relationId(value: ArtifactDocument['chat']): DocID | undefined {
  if (value === null || value === undefined) return undefined;

  return typeof value === 'object' ? value.id : value;
}

function toResult(doc: ArtifactDocument): ArtifactToolResult {
  return { id: doc.id, kind: doc.kind, title: doc.title ?? null, revision: doc.revision };
}

async function findArtifact(ctx: ToolCtx, pointer: DocID): Promise<ArtifactDocument> {
  const chatId = chatOf(ctx);
  const id = artifactIdOf(pointer);

  const doc = (await ctx.req.frogbot
    .findByID({
      collection: CHAT_ARTIFACTS_SLUG,
      id,
      depth: 0,
      req: outsideRunTransaction(ctx.req),
      overrideAccess: true,
    })
    .catch(() => undefined)) as ArtifactDocument | undefined;

  const docChat = doc ? relationId(doc.chat) : undefined;

  if (!doc || docChat === undefined || String(docChat) !== String(chatId)) {
    throw frogbotError('artifact.not-found');
  }

  return doc;
}

function outsideRunTransaction(req: FrogBotRequest): FrogBotRequest {
  const own = isolateObjectProperty(toPayloadRequest(req), 'transactionID');

  delete own.transactionID;

  return asAttachedRequest(own);
}

function toModelConflict(kind: AnyArtifactKind, conflict: ArtifactConflict): ArtifactConflict {
  return kind.toModel
    ? { ...conflict, latestContent: kind.toModel(conflict.latestContent) }
    : conflict;
}

function staleRead(
  kind: AnyArtifactKind,
  doc: ArtifactDocument,
  baseRevision: number,
): ArtifactConflict | undefined {
  if (doc.revision === baseRevision) return undefined;

  return toModelConflict(kind, {
    code: 'version_conflict',
    currentRevision: doc.revision,
    updatedBy: doc.updatedBy,
    latestContent: doc.content,
  });
}

async function saveArtifact(
  ctx: ToolCtx,
  kind: AnyArtifactKind,
  {
    id,
    baseRevision,
    content,
    title,
  }: { id: DocID; baseRevision: number; content: unknown; title?: string },
): Promise<ArtifactToolResult | ArtifactConflict> {
  try {
    const doc = (await ctx.req.frogbot.update({
      collection: CHAT_ARTIFACTS_SLUG,
      id,
      data: { content, revision: baseRevision, ...(title === undefined ? {} : { title }) },
      depth: 0,
      req: outsideRunTransaction(ctx.req),
      overrideAccess: ctx.overrideAccess,
      context: { [ARTIFACT_AGENT_CONTEXT_KEY]: chatOf(ctx) },
    })) as ArtifactDocument;

    return toResult(doc);
  } catch (error) {
    if (error instanceof FrogBotError && error.code === 'artifact.version-conflict') {
      return toModelConflict(kind, error.data as ArtifactConflict);
    }

    throw error;
  }
}

function kindOf(kinds: readonly AnyArtifactKind[], slug: string): AnyArtifactKind {
  const kind = kinds.find((candidate) => candidate.slug === slug);

  if (!kind) throw new Error(`This agent has no '${slug}' artifacts.`);

  return kind;
}

function checkContent(kind: AnyArtifactKind, content: unknown): unknown {
  const parsed = kind.content.safeParse(content);

  if (!parsed.success) {
    throw new Error(`The content doesn't fit the ${kind.slug} kind: ${parsed.error.message}`);
  }

  return parsed.data;
}

/**
 * Changes an artifact from a custom `ArtifactKind` tool. Reads the artifact, passes its content to
 * `update`, then checks and saves what `update` returns. When someone saved since `baseRevision`,
 * `update` isn't called and the agent gets the latest content back instead.
 */
export async function updateChatArtifact<TContent extends z.ZodType>(
  ctx: ToolCtx,
  kind: ArtifactKind<TContent>,
  {
    id,
    baseRevision,
    title,
    update,
  }: {
    id: DocID;
    baseRevision: number;
    title?: string;
    update: (content: z.output<TContent>) => z.input<TContent> | Promise<z.input<TContent>>;
  },
): Promise<ArtifactToolResult | ArtifactConflict> {
  const doc = await findArtifact(ctx, id);

  if (doc.kind !== kind.slug) {
    throw new Error(`Artifact ${doc.id} is a '${doc.kind}' artifact, not '${kind.slug}'.`);
  }

  const stale = staleRead(kind, doc, baseRevision);

  if (stale) return stale;

  const content = await update(doc.content as z.output<TContent>);

  return saveArtifact(ctx, kind, {
    id: doc.id,
    baseRevision,
    content: checkContent(kind, content),
    title,
  });
}

function contentSchema(kinds: readonly AnyArtifactKind[]): z.ZodType {
  const [first, ...rest] = kinds.map((kind) => kind.content as z.ZodType);

  return rest.length === 0 ? first : z.union([first, ...rest]);
}

const idInput = z
  .union([z.string(), z.number()])
  .describe('The artifact, as `artifact:<id>` or its bare id');

const baseRevisionInput = z
  .number()
  .int()
  .describe(
    'The revision you last read or wrote. A stale one returns `version_conflict` with the latest content.',
  );

/**
 * The tools an agent with `artifacts` gets: create, read and write, plus find-and-replace when a
 * kind's content is text. Writes carry the revision they build on, so an agent never saves over
 * a person's edit it hasn't read.
 */
export function artifactTools(kinds: readonly AnyArtifactKind[]): AnyTool[] {
  const slugs = kinds.map(({ slug }) => slug) as [string, ...string[]];
  const textKinds = kinds.filter(isTextKind);
  const content = contentSchema(kinds);

  const tools: AnyTool[] = [
    {
      slug: 'artifact_create',
      label: 'Artifact: Create',
      component: ARTIFACT_CARD,
      ownRow: true,
      description:
        'Create an artifact in this chat. It opens in the panel beside the chat, where the person can edit it too.',
      inputSchema: z.object({
        kind: z.enum(slugs).describe('The kind of artifact'),
        title: z.string().min(1).max(200).describe('A short title'),
        content: content.describe("The artifact's content, in its kind's shape"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      execute: async (
        { kind, title, content: value }: { kind: string; title: string; content: unknown },
        ctx,
      ) => {
        const checked = checkContent(kindOf(kinds, kind), value);

        const doc = (await ctx.req.frogbot.create({
          collection: CHAT_ARTIFACTS_SLUG,
          data: { kind, title, content: checked, chat: chatOf(ctx) },
          depth: 0,
          req: outsideRunTransaction(ctx.req),
          overrideAccess: ctx.overrideAccess,
          context: { [ARTIFACT_AGENT_CONTEXT_KEY]: chatOf(ctx) },
        })) as ArtifactDocument;

        return toResult(doc);
      },
    },
    {
      slug: 'artifact_list',
      label: 'Artifact: List',
      component: ARTIFACT_CARD,
      ownRow: true,
      description:
        'List the artifacts in this chat, newest first: id, kind, title, revision and who saved last.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
      execute: async (_input: Record<string, never>, ctx) => {
        const { docs } = await ctx.req.frogbot.find({
          collection: CHAT_ARTIFACTS_SLUG,
          where: { chat: { equals: chatOf(ctx) } },
          sort: '-updatedAt',
          limit: 50,
          depth: 0,
          req: outsideRunTransaction(ctx.req),
          overrideAccess: true,
        });

        return (docs as ArtifactDocument[]).map((doc) => ({
          ...toResult(doc),
          updatedBy: doc.updatedBy,
        }));
      },
    },
    {
      slug: 'artifact_read',
      label: 'Artifact: Read',
      component: ARTIFACT_CARD,
      ownRow: true,
      description:
        "Read an artifact's latest content and revision. Read before writing when the person may have edited it.",
      inputSchema: z.object({ id: idInput }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      execute: async ({ id }: { id: DocID }, ctx) => {
        const doc = await findArtifact(ctx, id);
        const kind = kinds.find((candidate) => candidate.slug === doc.kind);

        return {
          ...toResult(doc),
          updatedBy: doc.updatedBy,
          content: kind?.toModel ? kind.toModel(doc.content) : doc.content,
        };
      },
    },
    {
      slug: 'artifact_write',
      label: 'Artifact: Write',
      component: ARTIFACT_CARD,
      ownRow: true,
      description: "Replace an artifact's whole content. Pass the revision you last read or wrote.",
      inputSchema: z.object({
        id: idInput,
        baseRevision: baseRevisionInput,
        title: z.string().min(1).max(200).optional().describe('A new title, if it changed'),
        content: content.describe('The full new content'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      execute: async (
        {
          id,
          baseRevision,
          title,
          content: value,
        }: { id: DocID; baseRevision: number; title?: string; content: unknown },
        ctx,
      ) => {
        const doc = await findArtifact(ctx, id);
        const kind = kindOf(kinds, doc.kind);

        return saveArtifact(ctx, kind, {
          id: doc.id,
          baseRevision,
          content: checkContent(kind, value),
          title,
        });
      },
    },
  ];

  if (textKinds.length === 0) return tools;

  tools.push({
    slug: 'artifact_edit',
    label: 'Artifact: Edit',
    component: ARTIFACT_CARD,
    ownRow: true,
    description: `Find and replace text in a ${textKinds.map(({ slug }) => slug).join(' or ')} artifact. \`find\` must match exactly once unless \`all\` is true.`,
    inputSchema: z.object({
      id: idInput,
      baseRevision: baseRevisionInput,
      find: z.string().min(1).describe('The exact text to replace'),
      replace: z.string().describe('The text to put in its place'),
      all: z.boolean().optional().describe('Replace every match'),
    }),
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    execute: async (
      {
        id,
        baseRevision,
        find,
        replace,
        all,
      }: { id: DocID; baseRevision: number; find: string; replace: string; all?: boolean },
      ctx,
    ) => {
      const doc = await findArtifact(ctx, id);
      const kind = kindOf(kinds, doc.kind);

      if (!isTextKind(kind) || typeof doc.content !== 'string') {
        throw new Error(`A ${kind.slug} artifact isn't text. Use artifact_write.`);
      }

      const stale = staleRead(kind, doc, baseRevision);

      if (stale) return stale;

      const matches = doc.content.split(find).length - 1;

      if (matches === 0) {
        throw new Error('`find` matched nothing. Read the artifact and copy the text exactly.');
      }

      if (matches > 1 && !all) {
        throw new Error(`\`find\` matched ${matches} times. Add surrounding text, or set \`all\`.`);
      }

      const next = all
        ? doc.content.split(find).join(replace)
        : doc.content.replace(find, () => replace);

      return saveArtifact(ctx, kind, {
        id: doc.id,
        baseRevision,
        content: checkContent(kind, next),
      });
    },
  });

  return tools;
}
