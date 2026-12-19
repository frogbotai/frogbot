import { filesCollectionSlug } from 'frogbot/pieces';
import { z } from 'zod';

import { downloadLimits, type FigmaClient, FigmaError, requestSignal } from '../client.js';
import { defineAction } from '../define.js';
import {
  extensionOf,
  filePointer,
  formatTypes,
  safeName,
  savedFile,
  saveFile,
  sniffType,
} from '../files.js';
import { COST, link, nodeId, nodeIds, version } from '../inputs.js';
import { normalizeNodeId, resolveTarget } from '../links.js';
import { fetchNodes, type RawNode } from '../nodes.js';

/**
 * The longest edge a preview is rendered at, so the model sees it without resizing. Anthropic's
 * models downscale anything larger (Hermes, `tools/mcp/schema.py`).
 */
export const PREVIEW_EDGE = 1568;

const SAVED_IMAGE_CARD = '@frogbotai/ui/chat#SavedImageToolRender';

const imagesResponse = z.object({
  err: z.string().nullable().optional(),
  images: z.record(z.string(), z.string().nullable()).default({}),
});

const fillsResponse = z.object({
  meta: z.object({ images: z.record(z.string(), z.string().nullable()).default({}) }),
});

const scale = z
  .number()
  .min(0.01)
  .max(4)
  .optional()
  .describe('Image scale, from 0.01 to 4. Only PNG and JPG use it.');

function nodeTargets(input: { link: string; nodeIds?: string[] }): {
  fileKey: string;
  ids: string[];
} {
  const target = resolveTarget({ link: input.link });
  const ids = input.nodeIds
    ? [...new Set(input.nodeIds.map(normalizeNodeId))]
    : target.nodeId
      ? [target.nodeId]
      : [];

  if (ids.length === 0) {
    throw new FigmaError({
      reason: 'bad-request',
      message: 'The link has no node-id. Pass nodeIds, or use findFrame to list the frames first.',
    });
  }

  return { fileKey: target.fileKey, ids };
}

async function render({
  client,
  fileKey,
  query,
  signal,
}: {
  client: FigmaClient;
  fileKey: string;
  query: Record<string, string | number | boolean | undefined>;
  signal?: AbortSignal;
}): Promise<Record<string, string | null>> {
  const response = await client.get({
    path: `/v1/images/${encodeURIComponent(fileKey)}`,
    query,
    schema: imagesResponse,
    signal,
  });

  if (response.err) {
    throw new FigmaError({
      reason: 'render-failed',
      message: `Figma couldn't render the nodes: ${response.err.slice(0, 300)}.`,
    });
  }

  return response.images;
}

const failedFile = z.object({
  nodeId: z.string(),
  imageRef: z.string().optional(),
  reason: z.string(),
});

function failure(error: unknown): string {
  if (error instanceof FigmaError) return error.message;
  throw error;
}

const preview = savedFile.extend({
  nodeId: z.string(),
  name: z.string(),
  width: z.number(),
  height: z.number(),
  scale: z.number(),
});

export const renderPreview = defineAction({
  slug: 'renderPreview',
  label: { en: 'Render preview' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'rendered a Figma preview' : `rendered ${calls.length} Figma previews`,
  description: `Render one Figma frame or node as a PNG you can see, and save it so the person sees it in the chat. Its longest edge is at most ${PREVIEW_EDGE} px. ${COST}`,
  input: z.object({
    link,
    nodeId: nodeId.optional(),
    scale: scale.describe(
      `The largest scale to render at, from 0.01 to 4. The preview is rendered smaller when needed to keep its longest edge at most ${PREVIEW_EDGE} px.`,
    ),
    version,
  }),
  output: preview,
  component: SAVED_IMAGE_CARD,
  modelOutput: (output) => ({
    text: `Preview of "${output.name}" (node ${output.nodeId}), ${output.width}×${output.height} px, saved as ${output.filename} (id ${output.id}).`,
    files: [filePointer(output.id)],
  }),
  async run({ client, input, req, overrideAccess }) {
    filesCollectionSlug(req, 'Figma');

    const target = resolveTarget({ link: input.link, nodeId: input.nodeId });
    const signal = requestSignal(req);

    if (!target.nodeId) {
      throw new FigmaError({
        reason: 'bad-request',
        message: 'The link has no node-id. Use findFrame to list the frames, then pass nodeId.',
      });
    }

    const read = await fetchNodes({
      client,
      fileKey: target.fileKey,
      ids: [target.nodeId],
      depth: 1,
      version: input.version,
      signal,
    });

    const [{ node }] = read.nodes;
    const box = node.absoluteBoundingBox;
    const edge = box ? Math.max(box.width, box.height) : 0;

    if (!box || edge <= 0) {
      throw new FigmaError({
        reason: 'render-failed',
        message: `Node ${node.id} ("${node.name}") is a ${node.type} with no size, so it can't be rendered. Pick a frame inside it.`,
      });
    }

    const chosen = Math.min(input.scale ?? 4, PREVIEW_EDGE / edge);

    if (chosen < 0.01) {
      throw new FigmaError({
        reason: 'render-failed',
        message: `Node ${node.id} ("${node.name}") is ${Math.round(edge)} px long, too large to preview at ${PREVIEW_EDGE} px. Pick a smaller frame inside it.`,
      });
    }

    const rounded = Math.floor(chosen * 1000) / 1000;
    const images = await render({
      client,
      fileKey: target.fileKey,
      query: {
        ids: node.id,
        format: 'png',
        scale: rounded,
        use_absolute_bounds: true,
        version: input.version,
      },
      signal,
    });

    const url = images[node.id];

    if (!url) {
      throw new FigmaError({
        reason: 'render-failed',
        message: `Figma couldn't render node ${node.id} ("${node.name}"). It may be hidden or empty.`,
      });
    }

    const { data } = await client.download(url, signal);
    const saved = await saveFile({
      req,
      data,
      filename: `${safeName(node.name)}.png`,
      mimeType: 'image/png',
      overrideAccess,
    });

    return {
      ...saved,
      nodeId: node.id,
      name: node.name,
      width: Math.round(box.width * rounded),
      height: Math.round(box.height * rounded),
      scale: rounded,
    };
  },
});

const exportInput = z.object({
  link,
  nodeIds: nodeIds
    .max(downloadLimits.files)
    .optional()
    .describe(`The nodes to export, up to ${downloadLimits.files}. Defaults to the link's node.`),
  format: z.enum(['png', 'jpg', 'svg', 'pdf']).default('png'),
  scale,
  svgOutlineText: z
    .boolean()
    .optional()
    .describe('SVG only: draw text as outlines, so it looks right without the font. Default true.'),
  svgIncludeId: z.boolean().optional().describe('SVG only: add each layer name as an id.'),
  svgIncludeNodeId: z.boolean().optional().describe('SVG only: add each node id as data-node-id.'),
  svgSimplifyStroke: z
    .boolean()
    .optional()
    .describe('SVG only: simplify inside and outside strokes. Default true.'),
  useAbsoluteBounds: z
    .boolean()
    .optional()
    .describe("Use the node's full bounds, keeping cropped content, instead of what is visible."),
  contentsOnly: z
    .boolean()
    .optional()
    .describe('Render only the node, without what overlaps it. Default true.'),
  version,
});

export const exportNodes = defineAction({
  slug: 'exportNodes',
  label: { en: 'Export nodes' },
  summary: ({ calls }) => {
    const count = calls.reduce((total, call) => total + (call.input.nodeIds?.length ?? 1), 0);

    return count === 1 ? 'exported a Figma node' : `exported ${count} Figma nodes`;
  },
  description: `Export Figma nodes, such as a logo or an icon, as PNG, JPG, SVG or PDF files saved in the app, one per node. Saved files keep working after Figma's links expire. A node Figma can't render is listed in failed and the rest still save. Pass several ids at once rather than one call each. ${COST}`,
  input: exportInput,
  output: z.object({
    files: z.array(savedFile.extend({ nodeId: z.string() })),
    failed: z.array(failedFile),
  }),
  component: SAVED_IMAGE_CARD,
  async run({ client, input, req, overrideAccess }) {
    filesCollectionSlug(req, 'Figma');

    const { fileKey, ids } = nodeTargets(input);
    const signal = requestSignal(req);
    const images = await render({
      client,
      fileKey,
      query: {
        ids: ids.join(','),
        format: input.format,
        scale: input.scale,
        svg_outline_text: input.svgOutlineText,
        svg_include_id: input.svgIncludeId,
        svg_include_node_id: input.svgIncludeNodeId,
        svg_simplify_stroke: input.svgSimplifyStroke,
        use_absolute_bounds: input.useAbsoluteBounds,
        contents_only: input.contentsOnly,
        version: input.version,
      },
      signal,
    });

    const mimeType = formatTypes[input.format];
    const files: (z.output<typeof savedFile> & { nodeId: string })[] = [];
    const failed: z.output<typeof failedFile>[] = [];

    for (const id of ids) {
      const url = images[id];

      if (!url) {
        failed.push({
          nodeId: id,
          reason: `Figma couldn't render node ${id}. It may be hidden, empty or not in this file.`,
        });

        continue;
      }

      try {
        const { data } = await client.download(url, signal);
        const saved = await saveFile({
          req,
          data,
          filename: `${safeName(id.replace(/:/g, '-'))}.${input.format}`,
          mimeType,
          overrideAccess,
        });

        files.push({ ...saved, nodeId: id });
      } catch (error) {
        failed.push({ nodeId: id, reason: failure(error) });
      }
    }

    if (files.length === 0) {
      throw new FigmaError({
        reason: 'render-failed',
        message: `No node exported. ${failed.map((item) => item.reason).join(' ')}`,
      });
    }

    return { files, failed };
  },
});

function imageFills(node: RawNode): { imageRef: string; nodeId: string; name: string }[] {
  const found: { imageRef: string; nodeId: string; name: string }[] = [];
  const walk = (current: RawNode) => {
    if (current.visible === false) return;

    for (const fill of current.fills ?? []) {
      if (fill.type === 'IMAGE' && fill.imageRef && fill.visible !== false) {
        found.push({ imageRef: fill.imageRef, nodeId: current.id, name: current.name });
      }
    }

    for (const child of current.children ?? []) walk(child);
  };

  walk(node);

  return found;
}

export const exportImageFills = defineAction({
  slug: 'exportImageFills',
  label: { en: 'Export image fills' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'exported Figma images' : `exported Figma images ${calls.length} times`,
  description: `Save the original images placed in Figma nodes, such as a hero photo, at their uploaded size and without crops or effects, one file per image. Reads every visible image fill inside the nodes, skipping hidden layers and fills. At most ${downloadLimits.files} images per call; more are listed in failed. Costs a Tier-1 read and a Tier-2 call. ${COST}`,
  input: z.object({
    link,
    nodeIds: nodeIds
      .optional()
      .describe("The nodes whose images to save, up to 20. Defaults to the link's node."),
    version,
  }),
  output: z.object({
    files: z.array(savedFile.extend({ imageRef: z.string(), nodeId: z.string() })),
    failed: z.array(failedFile),
  }),
  component: SAVED_IMAGE_CARD,
  async run({ client, input, req, overrideAccess }) {
    filesCollectionSlug(req, 'Figma');

    const { fileKey, ids } = nodeTargets(input);
    const signal = requestSignal(req);
    const read = await fetchNodes({ client, fileKey, ids, version: input.version, signal });
    const unique = new Map<string, { imageRef: string; nodeId: string; name: string }>();

    for (const { node } of read.nodes) {
      for (const fill of imageFills(node)) {
        if (!unique.has(fill.imageRef)) unique.set(fill.imageRef, fill);
      }
    }

    if (unique.size === 0) return { files: [], failed: [] };

    const { meta } = await client.get({
      path: `/v1/files/${encodeURIComponent(fileKey)}/images`,
      schema: fillsResponse,
      tier: 2,
      signal,
    });

    const files: (z.output<typeof savedFile> & { imageRef: string; nodeId: string })[] = [];
    const failed: z.output<typeof failedFile>[] = [];

    for (const [index, fill] of [...unique.values()].entries()) {
      if (index >= downloadLimits.files) {
        failed.push({
          nodeId: fill.nodeId,
          imageRef: fill.imageRef,
          reason: `Over the ${downloadLimits.files} images one call saves. Export this node's images on their own.`,
        });

        continue;
      }

      const url = meta.images[fill.imageRef];

      if (!url) {
        failed.push({
          nodeId: fill.nodeId,
          imageRef: fill.imageRef,
          reason: `Figma has no file for image ${fill.imageRef}.`,
        });

        continue;
      }

      try {
        const download = await client.download(url, signal);
        const mimeType = sniffType(download.data, download.contentType);
        const saved = await saveFile({
          req,
          data: download.data,
          filename: `${safeName(fill.name)}-${fill.imageRef.slice(0, 8)}.${extensionOf(mimeType)}`,
          mimeType,
          overrideAccess,
        });

        files.push({ ...saved, imageRef: fill.imageRef, nodeId: fill.nodeId });
      } catch (error) {
        failed.push({ nodeId: fill.nodeId, imageRef: fill.imageRef, reason: failure(error) });
      }
    }

    return { files, failed };
  },
});
