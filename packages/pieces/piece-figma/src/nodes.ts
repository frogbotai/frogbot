import { z } from 'zod';

import type { FigmaClient } from './client.js';
import { FigmaError } from './client.js';

/**
 * How many levels below a node a read returns by default: Figma's own example depth for
 * `GET /v1/files/:key`, and the outline depth Activepieces' Figma piece uses.
 */
export const DEFAULT_DEPTH = 2;
/** At most this many nodes per call, as Figma's MCP server takes for its asset downloads. */
export const MAX_NODES = 20;

/** A raw node from Figma's file and nodes endpoints. Only the fields read here are typed. */
export type RawNode = {
  id: string;
  name: string;
  type: string;
  visible?: boolean;
  children?: RawNode[];
  absoluteBoundingBox?: { x: number; y: number; width: number; height: number } | null;
  characters?: string;
  style?: Record<string, unknown>;
  layoutMode?: string;
  layoutWrap?: string;
  itemSpacing?: number;
  counterAxisSpacing?: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  primaryAxisAlignItems?: string;
  counterAxisAlignItems?: string;
  layoutSizingHorizontal?: string;
  layoutSizingVertical?: string;
  cornerRadius?: number;
  fills?: RawPaint[];
  strokes?: RawPaint[];
  strokeWeight?: number;
  componentId?: string;
  opacity?: number;
};

type RawPaint = {
  type: string;
  visible?: boolean;
  opacity?: number;
  color?: { r: number; g: number; b: number; a: number };
  imageRef?: string;
  scaleMode?: string;
};

const rawNode: z.ZodType<RawNode> = z.lazy(() =>
  z
    .object({
      id: z.string(),
      name: z.string(),
      type: z.string(),
      children: z.array(rawNode).optional(),
    })
    .loose(),
);

const nodesResponse = z.object({
  name: z.string(),
  version: z.string().optional(),
  lastModified: z.string().optional(),
  nodes: z.record(
    z.string(),
    z
      .object({
        document: rawNode,
        components: z.record(z.string(), z.object({ name: z.string() }).loose()).optional(),
      })
      .nullable(),
  ),
});

const fileResponse = z.object({
  name: z.string(),
  version: z.string().optional(),
  lastModified: z.string().optional(),
  document: rawNode,
});

export type FigmaNodes = {
  fileName: string;
  version?: string;
  nodes: { node: RawNode; components: Record<string, string> }[];
};

/** A paint as `inspectNode` returns it: a hex color, a gradient's type, or an image fill's ref. */
export const paint = z.object({
  type: z.string(),
  color: z.string().optional(),
  opacity: z.number().optional(),
  imageRef: z.string().optional(),
  scaleMode: z.string().optional(),
});

export type InspectedNode = {
  id: string;
  name: string;
  type: string;
  hidden?: true;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  text?: string;
  typography?: Record<string, string | number>;
  layout?: Record<string, string | number | boolean>;
  cornerRadius?: number;
  opacity?: number;
  fills?: z.output<typeof paint>[];
  strokes?: z.output<typeof paint>[];
  strokeWeight?: number;
  component?: { id: string; name?: string };
  children?: InspectedNode[];
  childIds?: string[];
};

export const inspectedNode: z.ZodType<InspectedNode> = z.lazy(() =>
  z.object({
    id: z.string(),
    name: z.string(),
    type: z.string(),
    hidden: z.literal(true).optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
    text: z.string().optional(),
    typography: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
    layout: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
    cornerRadius: z.number().optional(),
    opacity: z.number().optional(),
    fills: z.array(paint).optional(),
    strokes: z.array(paint).optional(),
    strokeWeight: z.number().optional(),
    component: z.object({ id: z.string(), name: z.string().optional() }).optional(),
    children: z.array(inspectedNode).optional(),
    childIds: z.array(z.string()).optional(),
  }),
);

/** A frame's identity and size, as `findFrame` lists them. */
export const frameSummary = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  width: z.number().optional(),
  height: z.number().optional(),
});

export type FrameSummary = z.output<typeof frameSummary>;

const round = (value: number) => Math.round(value * 100) / 100;

function hex({ r, g, b }: { r: number; g: number; b: number }): string {
  const byte = (value: number) =>
    Math.round(Math.min(1, Math.max(0, value)) * 255)
      .toString(16)
      .padStart(2, '0');

  return `#${byte(r)}${byte(g)}${byte(b)}`;
}

function paints(list: RawPaint[] | undefined): z.output<typeof paint>[] | undefined {
  const visible = (list ?? []).filter((item) => item.visible !== false);

  if (visible.length === 0) return undefined;

  return visible.map((item) => {
    const alpha = (item.color?.a ?? 1) * (item.opacity ?? 1);

    return {
      type: item.type,
      ...(item.color ? { color: hex(item.color) } : {}),
      ...(alpha < 1 ? { opacity: round(alpha) } : {}),
      ...(item.imageRef ? { imageRef: item.imageRef } : {}),
      ...(item.scaleMode ? { scaleMode: item.scaleMode } : {}),
    };
  });
}

const TYPOGRAPHY = [
  'fontFamily',
  'fontStyle',
  'fontWeight',
  'fontSize',
  'lineHeightPx',
  'letterSpacing',
  'textAlignHorizontal',
  'textAlignVertical',
  'textCase',
  'textDecoration',
  'italic',
] as const;

function typography(style: Record<string, unknown> | undefined) {
  if (!style) return undefined;

  const result: Record<string, string | number> = {};

  for (const key of TYPOGRAPHY) {
    const value = style[key];

    if (typeof value === 'number') result[key] = round(value);
    else if (typeof value === 'string') result[key] = value;
    else if (value === true) result[key] = 'true';
  }

  return Object.keys(result).length ? result : undefined;
}

function layout(node: RawNode) {
  const entries: [string, string | number | boolean][] = [];

  if (node.layoutMode && node.layoutMode !== 'NONE') {
    entries.push(['mode', node.layoutMode]);
    if (node.itemSpacing !== undefined) entries.push(['gap', round(node.itemSpacing)]);
    if (node.layoutWrap === 'WRAP') {
      entries.push(['wrap', true]);
      if (node.counterAxisSpacing !== undefined) {
        entries.push(['rowGap', round(node.counterAxisSpacing)]);
      }
    }

    for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
      const value = node[`padding${side}`];
      if (value) entries.push([`padding${side}`, round(value)]);
    }

    if (node.primaryAxisAlignItems) entries.push(['mainAxisAlign', node.primaryAxisAlignItems]);
    if (node.counterAxisAlignItems) entries.push(['crossAxisAlign', node.counterAxisAlignItems]);
  }

  if (node.layoutSizingHorizontal) entries.push(['widthSizing', node.layoutSizingHorizontal]);
  if (node.layoutSizingVertical) entries.push(['heightSizing', node.layoutSizingVertical]);

  return entries.length ? Object.fromEntries(entries) : undefined;
}

/**
 * The design data an app needs from a node, `depth` levels down. A node at the last level lists
 * its children's ids instead, and `cut` says some were left out. `x` and `y` are relative to the
 * inspected root.
 */
export function inspect({
  node,
  depth,
  components = {},
}: {
  node: RawNode;
  depth: number;
  components?: Record<string, string>;
}): { node: InspectedNode; cut: boolean } {
  const origin = node.absoluteBoundingBox;
  let cut = false;

  const walk = (current: RawNode, level: number): InspectedNode => {
    const box = current.absoluteBoundingBox;
    const children = current.children ?? [];
    const component =
      current.type === 'INSTANCE' && current.componentId
        ? { id: current.componentId, name: components[current.componentId] }
        : current.type === 'COMPONENT'
          ? { id: current.id, name: current.name }
          : undefined;

    const result: InspectedNode = {
      id: current.id,
      name: current.name,
      type: current.type,
      ...(current.visible === false ? { hidden: true as const } : {}),
      ...(box && origin && current !== node
        ? { x: round(box.x - origin.x), y: round(box.y - origin.y) }
        : {}),
      ...(box ? { width: round(box.width), height: round(box.height) } : {}),
      ...(current.characters !== undefined ? { text: current.characters } : {}),
    };

    const type = current.type === 'TEXT' ? typography(current.style) : undefined;
    const flow = layout(current);
    const fills = paints(current.fills);
    const strokes = paints(current.strokes);

    if (type) result.typography = type;
    if (flow) result.layout = flow;
    if (current.cornerRadius) result.cornerRadius = round(current.cornerRadius);
    if (current.opacity !== undefined && current.opacity < 1) {
      result.opacity = round(current.opacity);
    }

    if (fills) result.fills = fills;
    if (strokes) {
      result.strokes = strokes;
      if (current.strokeWeight) result.strokeWeight = round(current.strokeWeight);
    }

    if (component) {
      result.component = component.name ? component : { id: component.id };
    }

    if (children.length === 0) return result;

    if (level >= depth) {
      cut = true;
      result.childIds = children.map((child) => child.id);
    } else {
      result.children = children.map((child) => walk(child, level + 1));
    }

    return result;
  };

  return { node: walk(node, 0), cut };
}

export function frameOf(node: RawNode): FrameSummary {
  const box = node.absoluteBoundingBox;

  return {
    id: node.id,
    name: node.name,
    type: node.type,
    ...(box ? { width: round(box.width), height: round(box.height) } : {}),
  };
}

/**
 * Reads nodes by id with one `GET /v1/files/:key/nodes` call, `depth` levels down (all levels
 * when `undefined`). A node Figma doesn't return throws; no other node stands in for it.
 */
export async function fetchNodes({
  client,
  fileKey,
  ids,
  depth,
  version,
  signal,
}: {
  client: FigmaClient;
  fileKey: string;
  ids: string[];
  depth?: number;
  version?: string;
  signal?: AbortSignal;
}): Promise<FigmaNodes> {
  const response = await client.get({
    path: `/v1/files/${encodeURIComponent(fileKey)}/nodes`,
    query: { ids: ids.join(','), depth, version },
    schema: nodesResponse,
    signal,
  });

  const missing = ids.filter((id) => response.nodes[id]?.document.id !== id);

  if (missing.length > 0) {
    throw new FigmaError({
      reason: 'not-found',
      message: `File "${response.name}" has no node ${missing.join(', ')}. The frame may have been deleted, or the link is to another version: copy a fresh link to the frame.`,
    });
  }

  return {
    fileName: response.name,
    version: response.version,
    nodes: ids.map((id) => {
      const entry = response.nodes[id]!;
      const components = Object.fromEntries(
        Object.entries(entry.components ?? {}).map(([key, value]) => [key, value.name]),
      );

      return { node: entry.document, components };
    }),
  };
}

/** Reads a whole file's pages and their top-level frames, with `depth=2`. */
export async function fetchOutline({
  client,
  fileKey,
  version,
  signal,
}: {
  client: FigmaClient;
  fileKey: string;
  version?: string;
  signal?: AbortSignal;
}) {
  const response = await client.get({
    path: `/v1/files/${encodeURIComponent(fileKey)}`,
    query: { depth: 2, version },
    schema: fileResponse,
    signal,
  });

  return {
    fileName: response.name,
    version: response.version,
    pages: (response.document.children ?? []).map((page) => ({
      id: page.id,
      name: page.name,
      frames: (page.children ?? []).map(frameOf),
    })),
  };
}
