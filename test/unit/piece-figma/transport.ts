import type { FrogBotRequest } from 'frogbot';
import { vi } from 'vitest';

import type { RawNode } from '../../../packages/pieces/piece-figma/src/nodes.js';

/**
 * A file with a desktop and a mobile layout, in the shapes Figma's `GET /v1/files/:key`,
 * `GET /v1/files/:key/nodes`, `GET /v1/images/:key` and `GET /v1/files/:key/images` return
 * (developers.figma.com/docs/rest-api/file-endpoints, fetched 2026-12-14).
 */
export const FILE_KEY = 'AbC123xyz';

const box = (x: number, y: number, width: number, height: number) => ({
  absoluteBoundingBox: { x, y, width, height },
});

const white = { type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 } };

export const mobile: RawNode = {
  id: '1:50',
  name: 'Mobile',
  type: 'FRAME',
  ...box(2000, 0, 375, 812),
  layoutMode: 'VERTICAL',
  itemSpacing: 16,
  paddingTop: 24,
  paddingRight: 24,
  paddingBottom: 24,
  paddingLeft: 24,
  primaryAxisAlignItems: 'MIN',
  counterAxisAlignItems: 'CENTER',
  fills: [white],
  children: [
    {
      id: '1:51',
      name: 'Logo',
      type: 'INSTANCE',
      componentId: '9:1',
      ...box(2024, 24, 120, 32),
      fills: [],
      children: [{ id: '1:52', name: 'Mark', type: 'VECTOR', ...box(2024, 24, 32, 32) }],
    },
    {
      id: '1:53',
      name: 'Headline',
      type: 'TEXT',
      characters: 'Ship mobile faster',
      ...box(2024, 72, 327, 38),
      style: {
        fontFamily: 'Inter',
        fontWeight: 700,
        fontSize: 32,
        lineHeightPx: 38.4,
        textAlignHorizontal: 'LEFT',
      },
      fills: [{ type: 'SOLID', color: { r: 0.0667, g: 0.0667, b: 0.0667, a: 1 } }],
    },
    {
      id: '1:54',
      name: 'Hero',
      type: 'RECTANGLE',
      ...box(2024, 126, 327, 240),
      cornerRadius: 12,
      fills: [{ type: 'IMAGE', imageRef: 'heroMobile00ref', scaleMode: 'FILL' }],
    },
  ],
};

export const desktop: RawNode = {
  id: '1:2',
  name: 'Desktop',
  type: 'FRAME',
  ...box(0, 0, 1440, 900),
  fills: [white],
  children: [
    {
      id: '1:3',
      name: 'Headline',
      type: 'TEXT',
      characters: 'Ship desktop faster',
      ...box(120, 120, 800, 64),
    },
    {
      id: '1:4',
      name: 'Hero',
      type: 'RECTANGLE',
      ...box(720, 200, 600, 500),
      fills: [{ type: 'IMAGE', imageRef: 'heroDesktop0ref' }],
    },
  ],
};

export const page: RawNode = {
  id: '0:1',
  name: 'Page 1',
  type: 'CANVAS',
  children: [desktop, mobile],
};

const document: RawNode = { id: '0:0', name: 'Document', type: 'DOCUMENT', children: [page] };

function index(node: RawNode, into = new Map<string, RawNode>()) {
  into.set(node.id, node);

  for (const child of node.children ?? []) index(child, into);

  return into;
}

const nodesById = index(document);

/** A node with only `depth` levels of children, as Figma's `depth` parameter returns it. */
export function trim(node: RawNode, depth: number | undefined): RawNode {
  if (depth === undefined || !node.children) return node;
  if (depth <= 0) {
    const { children: _children, ...rest } = node;

    return rest;
  }

  return { ...node, children: node.children.map((child) => trim(child, depth - 1)) };
}

export const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
export const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

export type Captured = { url: URL; headers: Headers; redirect?: RequestRedirect; method: string };

export function json(value: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

type Route = (request: Captured) => Response | undefined;

/** Stubs `fetch` with a Figma API and CDN that serve the file above. `route` answers first. */
export function figmaServer(route: Route = () => undefined) {
  const requests: Captured[] = [];

  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => Promise.resolve(serve(input, init))),
  );

  function serve(input: Parameters<typeof fetch>[0], init?: RequestInit): Response {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const request: Captured = {
      url,
      headers: new Headers(init?.headers),
      redirect: init?.redirect,
      method: init?.method ?? 'GET',
    };

    requests.push(request);

    const answer = route(request);
    if (answer) return answer;

    const depth = url.searchParams.has('depth') ? Number(url.searchParams.get('depth')) : undefined;

    const ids = url.searchParams.get('ids')?.split(',') ?? [];

    if (url.hostname === 'cdn.figma.test') {
      return new Response(url.pathname.endsWith('.jpg') ? JPEG : PNG, {
        headers: { 'content-type': 'binary/octet-stream' },
      });
    }

    if (url.pathname === `/v1/files/${FILE_KEY}`) {
      return json({ name: 'Landing', version: '42', document: trim(document, depth) });
    }

    if (url.pathname === `/v1/files/${FILE_KEY}/nodes`) {
      return json({
        name: 'Landing',
        version: '42',
        nodes: Object.fromEntries(
          ids.map((id) => {
            const node = nodesById.get(id);

            return [
              id,
              node
                ? { document: trim(node, depth), components: { '9:1': { name: 'Brand/Logo' } } }
                : null,
            ];
          }),
        ),
      });
    }

    if (url.pathname === `/v1/images/${FILE_KEY}`) {
      return json({
        err: null,
        images: Object.fromEntries(
          ids.map((id) => [
            id,
            nodesById.has(id) ? `https://cdn.figma.test/render/${id.replace(':', '-')}.png` : null,
          ]),
        ),
      });
    }

    if (url.pathname === `/v1/files/${FILE_KEY}/images`) {
      return json({
        error: false,
        status: 200,
        meta: {
          images: {
            heroMobile00ref: 'https://cdn.figma.test/fill/heroMobile.jpg',
            heroDesktop0ref: 'https://cdn.figma.test/fill/heroDesktop.jpg',
          },
        },
      });
    }

    return json({ status: 404, err: 'Not found' }, 404);
  }

  return requests;
}

/** A request with a files collection whose `create` records what was saved. */
export function filesRequest({
  files = true,
  auth = { accessToken: 'figd_personal' },
}: {
  files?: boolean;
  auth?: Record<string, unknown>;
} = {}) {
  let next = 0;
  const create = vi.fn(({ file }: { file: { name: string; mimetype: string; data: Buffer } }) => {
    next += 1;

    return Promise.resolve({
      id: `saved${next}`,
      filename: file.name,
      url: `/api/files/file/${file.name}`,
    });
  });

  const req = {
    url: 'https://app.test/api',
    headers: new Headers(),
    user: null,
    frogbot: {
      config: files ? { files: { slug: 'files' } } : {},
      create,
      createRequest: () => Promise.resolve(req),
      connections: {
        resolvePieceCredential: vi.fn().mockResolvedValue({ auth, key: {} }),
      },
    },
  } as unknown as FrogBotRequest;

  return { req, create };
}
