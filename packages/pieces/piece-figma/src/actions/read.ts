import { z } from 'zod';

import { FigmaError, requestSignal } from '../client.js';
import { defineAction } from '../define.js';
import { COST, link, nodeId, nodeIds, version } from '../inputs.js';
import { normalizeNodeId, resolveTarget } from '../links.js';
import {
  DEFAULT_DEPTH,
  fetchNodes,
  fetchOutline,
  frameOf,
  frameSummary,
  inspect,
  inspectedNode,
} from '../nodes.js';

const depth = z
  .number()
  .int()
  .min(0)
  .max(10)
  .default(DEFAULT_DEPTH)
  .describe(
    "How many levels of children to return. Nodes at the last level list their children's ids instead; inspect those to go deeper.",
  );

const page = z.object({ id: z.string(), name: z.string(), frames: z.array(frameSummary) });

const findFrameOutput = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('frame'),
    fileKey: z.string(),
    fileName: z.string(),
    version: z.string().optional(),
    frame: frameSummary,
    inspection: inspectedNode,
    cut: z.boolean(),
  }),
  z.object({
    kind: z.literal('file'),
    fileKey: z.string(),
    fileName: z.string(),
    version: z.string().optional(),
    pages: z.array(page),
  }),
]);

export const findFrame = defineAction({
  slug: 'findFrame',
  label: { en: 'Find frame' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'found a Figma frame' : `found ${calls.length} Figma frames`,
  description: `Find the frame a Figma link points at, and read its text, layout and styles in the same call. A link with a node-id returns exactly that node, or fails: it never returns another. A link to a whole file or a page lists its pages and top-level frames with their ids and sizes, so you can ask which one to use. ${COST}`,
  input: z.object({
    link,
    nodeId: nodeId.optional(),
    depth,
    version,
  }),
  output: findFrameOutput,
  idempotent: true,
  annotations: { readOnlyHint: true },
  async run({ client, input, req }) {
    const target = resolveTarget({ link: input.link, nodeId: input.nodeId });
    const signal = requestSignal(req);

    if (!target.nodeId) {
      const outline = await fetchOutline({
        client,
        fileKey: target.fileKey,
        version: input.version,
        signal,
      });

      return { kind: 'file' as const, fileKey: target.fileKey, ...outline };
    }

    const read = await fetchNodes({
      client,
      fileKey: target.fileKey,
      ids: [target.nodeId],
      depth: input.depth + 1,
      version: input.version,
      signal,
    });

    const [{ node, components, styles }] = read.nodes;

    if (node.type === 'CANVAS') {
      return {
        kind: 'file' as const,
        fileKey: target.fileKey,
        fileName: read.fileName,
        version: read.version,
        pages: [{ id: node.id, name: node.name, frames: (node.children ?? []).map(frameOf) }],
      };
    }

    const inspection = inspect({ node, depth: input.depth, components, styles });

    return {
      kind: 'frame' as const,
      fileKey: target.fileKey,
      fileName: read.fileName,
      version: read.version,
      frame: frameOf(node),
      inspection: inspection.node,
      cut: inspection.cut,
    };
  },
});

export const inspectNode = defineAction({
  slug: 'inspectNode',
  label: { en: 'Inspect nodes' },
  summary: ({ calls }) => {
    const count = calls.reduce((total, call) => total + (call.input.nodeIds?.length ?? 1), 0);

    return count === 1 ? 'inspected a Figma node' : `inspected ${count} Figma nodes`;
  },
  description: `Read Figma nodes, such as a frame's children, with one call: each node's text, size, position, auto-layout, spacing, typography, fills and component, to a depth. Pass several ids at once rather than one call each. ${COST}`,
  input: z.object({
    link,
    nodeIds: nodeIds
      .optional()
      .describe("The nodes to read, up to 20. Defaults to the link's node."),
    depth,
    version,
  }),
  output: z.object({
    fileKey: z.string(),
    fileName: z.string(),
    version: z.string().optional(),
    nodes: z.array(inspectedNode),
    cut: z
      .boolean()
      .describe(
        'Whether some nodes list childIds instead of children. Inspect those to go deeper.',
      ),
  }),
  idempotent: true,
  annotations: { readOnlyHint: true },
  async run({ client, input, req }) {
    const target = resolveTarget({ link: input.link });
    const ids = input.nodeIds
      ? [...new Set(input.nodeIds.map(normalizeNodeId))]
      : target.nodeId
        ? [target.nodeId]
        : [];

    if (ids.length === 0) {
      throw new FigmaError({
        reason: 'bad-request',
        message:
          'The link has no node-id. Pass nodeIds, or use findFrame to list the frames first.',
      });
    }

    const read = await fetchNodes({
      client,
      fileKey: target.fileKey,
      ids,
      depth: input.depth + 1,
      version: input.version,
      signal: requestSignal(req),
    });

    let cut = false;
    const nodes = read.nodes.map(({ node, components, styles }) => {
      const result = inspect({ node, depth: input.depth, components, styles });
      cut ||= result.cut;

      return result.node;
    });

    return {
      fileKey: target.fileKey,
      fileName: read.fileName,
      version: read.version,
      nodes,
      cut,
    };
  },
});
