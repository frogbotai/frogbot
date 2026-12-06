import type { DocID } from '../collections/config/types.js';
import { toPayloadRequest } from '../seams/request.js';
import type { FrogBotRequest } from '../types/request.js';
import { CHAT_ARTIFACTS_SLUG } from './collection.js';
import { artifactIdOf } from './pointer.js';
import type { ArtifactDocument } from './types.js';

type Part = Record<string, unknown>;

function toolName(part: Part): string | undefined {
  if (typeof part.toolName === 'string') return part.toolName;

  return typeof part.type === 'string' && part.type.startsWith('tool-')
    ? part.type.slice('tool-'.length)
    : undefined;
}

function assetIds(value: unknown): DocID[] {
  return Array.isArray(value)
    ? value.map((asset: unknown) =>
        typeof asset === 'object' && asset !== null && 'id' in asset
          ? (asset.id as DocID)
          : (asset as DocID),
      )
    : [];
}

/**
 * Copies a chat's artifacts into its branch, at their latest content and revision, and returns a
 * function that points a copied message part's artifact tool call, or the panel context a person's
 * message carried, at the copies.
 */
export async function copyArtifactsToBranch({
  req,
  from,
  to,
}: {
  req: FrogBotRequest;
  from: DocID;
  to: DocID;
}): Promise<(part: Part) => Part> {
  const ids = new Map<string, DocID>();

  const { docs } = await req.frogbot.find({
    collection: CHAT_ARTIFACTS_SLUG,
    where: { chat: { equals: from } },
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });

  for (const doc of docs as Array<ArtifactDocument & { assets?: unknown }>) {
    const copy = (await req.frogbot.create({
      collection: CHAT_ARTIFACTS_SLUG,
      data: {
        kind: doc.kind,
        title: doc.title ?? null,
        content: doc.content,
        chat: to,
        assets: assetIds(doc.assets),
      },
      depth: 0,
      req,
      overrideAccess: true,
    })) as ArtifactDocument;

    await toPayloadRequest(req).payload.db.updateOne({
      collection: CHAT_ARTIFACTS_SLUG,
      id: copy.id,
      data: { revision: doc.revision, updatedBy: doc.updatedBy },
      req: toPayloadRequest(req),
    });

    ids.set(String(doc.id), copy.id);
  }

  const copyOf = (id: unknown): DocID | undefined => {
    if (typeof id !== 'string' && typeof id !== 'number') return undefined;

    try {
      return ids.get(String(artifactIdOf(id)));
    } catch {
      return undefined;
    }
  };

  const swap = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(swap);

    if (typeof value !== 'object' || value === null || !('id' in value)) return value;

    const next = copyOf(value.id);

    if (next === undefined) return value;

    return {
      ...value,
      id:
        typeof value.id === 'string' && value.id.startsWith('artifact:')
          ? `artifact:${next}`
          : next,
    };
  };

  return (part) => {
    if (ids.size === 0) return part;

    if (part.type === 'data-panel-context' && isArtifactContext(part.data)) {
      const { id } = part.data;
      const next = copyOf(id);

      if (next === undefined) return part;

      return {
        ...part,
        data: {
          ...part.data,
          id:
            typeof id === 'string' && id.startsWith('artifact:')
              ? `artifact:${next}`
              : String(next),
        },
      };
    }

    return toolName(part)?.startsWith('artifact_')
      ? { ...part, input: swap(part.input), output: swap(part.output) }
      : part;
  };
}

function isArtifactContext(data: unknown): data is { kind: 'artifact'; id: unknown } {
  return typeof data === 'object' && data !== null && 'kind' in data && data.kind === 'artifact';
}
