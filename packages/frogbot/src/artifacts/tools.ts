import { isolateObjectProperty } from 'payload';
import { z } from 'zod';

import type { DocID } from '../collections/config/types.js';
import { frogbotError } from '../errors/catalog.js';
import { FrogBotError } from '../errors/FrogBotError.js';
import { asAttachedRequest, toPayloadRequest } from '../seams/request.js';
import type { AnyTool, ToolCtx } from '../tools/types.js';
import type { FrogBotRequest } from '../types/request.js';
import {
  ARTIFACT_AGENT_CONTEXT_KEY,
  artifactEditContext,
  CHAT_ARTIFACTS_SLUG,
  suggestionsOf,
} from './collection.js';
import { editsOf, editsText, resolveArtifactMode } from './mode.js';
import { artifactIdOf } from './pointer.js';
import {
  anchorAt,
  assertUntouched,
  diffText,
  matchRanges,
  type TextChange,
  toModelSuggestion,
} from './suggestions.js';
import type { AnyArtifactKind, ArtifactConflict, ArtifactDocument } from './types.js';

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

/** What a write in a `'suggest'` mode returns: the changes it proposed, none of them saved yet. */
export type ArtifactProposedResult = ArtifactToolResult & {
  /** The ids of the suggestions the write added. The content is unchanged until a person accepts them. */
  suggestions: string[];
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

type ArtifactSave = {
  id: DocID;
  baseRevision: number;
  content: unknown;
  title?: string;
  suggestions?: unknown[];
  changes?: TextChange[];
};

async function saveArtifact(
  ctx: ToolCtx,
  kind: AnyArtifactKind,
  input: ArtifactSave,
): Promise<ArtifactToolResult | ArtifactConflict> {
  const saved = await saveDocument(ctx, kind, input);

  return 'code' in saved ? saved : toResult(saved);
}

async function saveDocument(
  ctx: ToolCtx,
  kind: AnyArtifactKind,
  { id, baseRevision, content, title, suggestions, changes }: ArtifactSave,
): Promise<ArtifactDocument | ArtifactConflict> {
  try {
    return (await ctx.req.frogbot.update({
      collection: CHAT_ARTIFACTS_SLUG,
      id,
      data: {
        content,
        revision: baseRevision,
        ...(title === undefined ? {} : { title }),
        ...(suggestions === undefined ? {} : { suggestions }),
      },
      depth: 0,
      req: outsideRunTransaction(ctx.req),
      overrideAccess: ctx.overrideAccess,
      context: {
        [ARTIFACT_AGENT_CONTEXT_KEY]: chatOf(ctx),
        ...artifactEditContext(id, baseRevision, content, changes),
      },
    })) as ArtifactDocument;
  } catch (error) {
    if (error instanceof FrogBotError && error.code === 'artifact.version-conflict') {
      return toModelConflict(kind, error.data as ArtifactConflict);
    }

    throw error;
  }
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

async function propose(
  ctx: ToolCtx,
  kind: AnyArtifactKind,
  doc: ArtifactDocument & { content: string },
  baseRevision: number,
  changes: TextChange[],
): Promise<ArtifactProposedResult | ArtifactConflict> {
  if (changes.length === 0) return { ...toResult(doc), suggestions: [] };

  assertUntouched(doc.content, changes, suggestionsOf(doc));

  const existing = suggestionsOf(doc);
  const added = changes.map((change) => ({
    anchor: anchorAt(doc.content, change),
    change: change.change,
  }));

  const saved = await saveDocument(ctx, kind, {
    id: doc.id,
    baseRevision,
    content: doc.content,
    suggestions: [...existing, ...added],
  });

  if ('code' in saved) return saved;

  const before = new Set(existing.map(({ id }) => id));
  const ids = suggestionsOf(saved)
    .filter(({ id }) => !before.has(id))
    .map(({ id }) => id);

  return { ...toResult(saved), suggestions: ids };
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
 * Reads an artifact in the current chat for a custom `ArtifactKind` tool. Throws `artifact.not-found`
 * when the id does not exist or belongs to another chat.
 */
export async function readChatArtifact(ctx: ToolCtx, id: DocID): Promise<ArtifactDocument> {
  return findArtifact(ctx, id);
}

type ArtifactWrite = { id: DocID; baseRevision: number; content: unknown; title?: string };

async function writeArtifact(
  ctx: ToolCtx,
  kind: AnyArtifactKind,
  { id, baseRevision, content, title }: ArtifactWrite,
  current?: ArtifactDocument,
): Promise<ArtifactToolResult | ArtifactProposedResult | ArtifactConflict> {
  const next = checkContent(kind, content);

  if (typeof next !== 'string') {
    return saveArtifact(ctx, kind, { id, baseRevision, content: next, title });
  }

  const doc = current ?? (await findArtifact(ctx, id));

  if (doc.kind !== kind.slug) throw frogbotError('artifact.not-found');

  const conflict = staleRead(kind, doc, baseRevision);

  if (conflict) return conflict;

  if (typeof doc.content === 'string') {
    const mode = await resolveArtifactMode({ req: ctx.req, kind, id: doc.id });

    if (editsOf(mode) === 'suggest') {
      return propose(
        ctx,
        kind,
        { ...doc, content: doc.content },
        baseRevision,
        diffText(doc.content, next),
      );
    }

    const open = suggestionsOf(doc);

    if (open.length) {
      assertUntouched(doc.content, diffText(doc.content, next, { exact: true }), open);
    }
  }

  return saveArtifact(ctx, kind, { id: doc.id, baseRevision, content: next, title });
}

/**
 * Saves a custom tool's update with the same revision, mode and suggestion checks as artifact_write.
 */
export async function updateChatArtifact(
  ctx: ToolCtx,
  kind: AnyArtifactKind,
  input: ArtifactWrite,
): Promise<ArtifactToolResult | ArtifactProposedResult | ArtifactConflict> {
  return writeArtifact(ctx, kind, input);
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
        "Read an artifact's latest content and revision, the person's mode and what your writes do in it, and its open suggestions. The content never has a suggestion applied. Read before writing when the person may have edited it.",
      inputSchema: z.object({ id: idInput }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      execute: async ({ id }: { id: DocID }, ctx) => {
        const doc = await findArtifact(ctx, id);
        const kind = kinds.find((candidate) => candidate.slug === doc.kind);
        const mode = kind && (await resolveArtifactMode({ req: ctx.req, kind, id: doc.id }));
        const suggestions = suggestionsOf(doc);

        return {
          ...toResult(doc),
          updatedBy: doc.updatedBy,
          content: kind?.toModel ? kind.toModel(doc.content) : doc.content,
          ...(mode ? { mode: mode.slug, edits: editsText(mode) } : {}),
          ...(suggestions.length > 0
            ? {
                suggestions: suggestions.map((suggestion) =>
                  toModelSuggestion(doc.content, suggestion),
                ),
              }
            : {}),
        };
      },
    },
    {
      slug: 'artifact_write',
      label: 'Artifact: Write',
      component: ARTIFACT_CARD,
      ownRow: true,
      description:
        "Replace an artifact's whole content. Pass the revision you last read or wrote. In a mode where edits suggest, the differences become suggestions and the title stays as it is.",
      inputSchema: z.object({
        id: idInput,
        baseRevision: baseRevisionInput,
        title: z.string().min(1).max(200).optional().describe('A new title, if it changed'),
        content: content.describe('The full new content'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      execute: async (input: ArtifactWrite, ctx) => {
        const doc = await findArtifact(ctx, input.id);
        const kind = kindOf(kinds, doc.kind);

        return writeArtifact(ctx, kind, { ...input, id: doc.id }, doc);
      },
    },
  ];

  if (textKinds.length === 0) return tools;

  tools.push({
    slug: 'artifact_edit',
    label: 'Artifact: Edit',
    component: ARTIFACT_CARD,
    ownRow: true,
    description: `Find and replace text in a ${textKinds.map(({ slug }) => slug).join(' or ')} artifact. \`find\` must match exactly once unless \`all\` is true. In a mode where edits suggest, each match becomes a suggestion.`,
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

      const conflict = staleRead(kind, doc, baseRevision);

      if (conflict) return conflict;

      const matches = matchRanges(doc.content, find);

      if (matches.length === 0) {
        throw new Error('`find` matched nothing. Read the artifact and copy the text exactly.');
      }

      if (matches.length > 1 && !all) {
        throw new Error(
          `\`find\` matched ${matches.length} times. Add surrounding text, or set \`all\`.`,
        );
      }

      const changes = matches.map((range) => ({ ...range, change: replace }));
      const mode = await resolveArtifactMode({ req: ctx.req, kind, id: doc.id });

      if (editsOf(mode) === 'suggest') {
        return propose(ctx, kind, { ...doc, content: doc.content }, baseRevision, changes);
      }

      assertUntouched(doc.content, changes, suggestionsOf(doc));

      const next = all
        ? doc.content.split(find).join(replace)
        : doc.content.replace(find, () => replace);

      return saveArtifact(ctx, kind, {
        id: doc.id,
        baseRevision,
        content: checkContent(kind, next),
        changes,
      });
    },
  });

  return tools;
}
