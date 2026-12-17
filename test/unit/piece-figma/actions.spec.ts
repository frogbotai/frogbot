import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

import { pieceInstanceTools } from '../../../packages/frogbot/src/pieces/definePiece.js';
import { downloadLimits } from '../../../packages/pieces/piece-figma/src/client.js';
import { createFigma } from '../../../packages/pieces/piece-figma/src/index.js';
import { figmaServer, FILE_KEY, filesRequest, json, PNG } from './transport.js';

const figma = createFigma({ auth: { accessToken: 'figd_personal' } });
const fileLink = `https://www.figma.com/design/${FILE_KEY}/Landing`;
const mobileLink = `${fileLink}?node-id=1-50&t=abc-0`;
const desktopLink = `${fileLink}?node-id=1-2`;

const bytes = downloadLimits.bytes;

afterEach(() => {
  downloadLimits.bytes = bytes;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('findFrame', () => {
  it('returns the linked mobile frame with its headline, and never the desktop frame', async () => {
    const requests = figmaServer();
    const { req } = filesRequest();

    const result = await figma.findFrame({ req, input: { link: mobileLink } });

    expect(result).toMatchObject({
      kind: 'frame',
      fileKey: FILE_KEY,
      fileName: 'Landing',
      frame: { id: '1:50', name: 'Mobile', type: 'FRAME', width: 375, height: 812 },
    });
    expect(JSON.stringify(result)).toContain('Ship mobile faster');
    expect(JSON.stringify(result)).not.toMatch(/Desktop|desktop|1:2"/);
    expect(requests).toHaveLength(1);
    expect(requests[0].url.pathname).toBe(`/v1/files/${FILE_KEY}/nodes`);
    expect(requests[0].url.searchParams.get('ids')).toBe('1:50');
    expect(requests[0].url.searchParams.get('depth')).toBe('3');
    expect(requests[0].headers.get('x-figma-token')).toBe('figd_personal');
    expect(requests[0].headers.get('authorization')).toBeNull();
    expect(requests[0].redirect).toBe('error');
  });

  it('inspects text, layout, typography, fills and components in the same call', async () => {
    figmaServer();
    const { req } = filesRequest();

    const result = await figma.findFrame({ req, input: { link: mobileLink, depth: 1 } });

    expect(result).toMatchObject({ kind: 'frame', cut: true });
    expect('inspection' in result && result.inspection).toEqual({
      id: '1:50',
      name: 'Mobile',
      type: 'FRAME',
      width: 375,
      height: 812,
      layout: {
        mode: 'VERTICAL',
        gap: 16,
        paddingTop: 24,
        paddingRight: 24,
        paddingBottom: 24,
        paddingLeft: 24,
        mainAxisAlign: 'MIN',
        crossAxisAlign: 'CENTER',
      },
      fills: [{ type: 'SOLID', color: '#ffffff' }],
      children: [
        {
          id: '1:51',
          name: 'Logo',
          type: 'INSTANCE',
          x: 24,
          y: 24,
          width: 120,
          height: 32,
          component: { id: '9:1', name: 'Brand/Logo' },
          childIds: ['1:52'],
        },
        {
          id: '1:53',
          name: 'Headline',
          type: 'TEXT',
          x: 24,
          y: 72,
          width: 327,
          height: 38,
          text: 'Ship mobile faster',
          typography: {
            fontFamily: 'Inter',
            fontWeight: 700,
            fontSize: 32,
            lineHeightPx: 38.4,
            textAlignHorizontal: 'LEFT',
          },
          fills: [{ type: 'SOLID', color: '#111111' }],
        },
        {
          id: '1:54',
          name: 'Hero',
          type: 'RECTANGLE',
          x: 24,
          y: 126,
          width: 327,
          height: 240,
          cornerRadius: 12,
          fills: [{ type: 'IMAGE', imageRef: 'heroMobile00ref', scaleMode: 'FILL' }],
        },
      ],
    });
  });

  it('lists pages and top-level frames with sizes for a whole-file link, at depth 2', async () => {
    const requests = figmaServer();
    const { req } = filesRequest();

    const result = await figma.findFrame({ req, input: { link: fileLink, version: '41' } });

    expect(result).toEqual({
      kind: 'file',
      fileKey: FILE_KEY,
      fileName: 'Landing',
      version: '42',
      pages: [
        {
          id: '0:1',
          name: 'Page 1',
          frames: [
            { id: '1:2', name: 'Desktop', type: 'FRAME', width: 1440, height: 900 },
            { id: '1:50', name: 'Mobile', type: 'FRAME', width: 375, height: 812 },
          ],
        },
      ],
    });
    expect(requests[0].url.pathname).toBe(`/v1/files/${FILE_KEY}`);
    expect(requests[0].url.searchParams.get('depth')).toBe('2');
    expect(requests[0].url.searchParams.get('version')).toBe('41');
  });

  it("lists a page's frames when the link is to a page", async () => {
    figmaServer();
    const { req } = filesRequest();

    const result = await figma.findFrame({ req, input: { link: `${fileLink}?node-id=0-1` } });

    expect(result).toMatchObject({
      kind: 'file',
      pages: [{ id: '0:1', frames: [{ id: '1:2' }, { id: '1:50' }] }],
    });
  });

  it('throws for a missing node instead of falling back to another', async () => {
    figmaServer();
    const { req } = filesRequest();

    await expect(
      figma.findFrame({ req, input: { link: `${fileLink}?node-id=7-7` } }),
    ).rejects.toThrow(/has no node 7:7.*docs\.frogbot\.ai\/pieces\/figma#not-found/);
  });

  it('throws when Figma answers with a different node than the one asked for', async () => {
    figmaServer(({ url }) =>
      url.pathname.endsWith('/nodes')
        ? json({
            name: 'Landing',
            nodes: { '1:50': { document: { id: '1:2', name: 'Desktop', type: 'FRAME' } } },
          })
        : undefined,
    );

    const { req } = filesRequest();

    await expect(figma.findFrame({ req, input: { link: mobileLink } })).rejects.toThrow(
      /has no node 1:50/,
    );
  });

  it('refuses a nodeId that disagrees with the link', async () => {
    const requests = figmaServer();
    const { req } = filesRequest();

    await expect(
      figma.findFrame({ req, input: { link: mobileLink, nodeId: '1:2' } }),
    ).rejects.toThrow(/link points at node 1:50, but nodeId is 1:2/);
    expect(requests).toHaveLength(0);
  });
});

describe('inspectNode', () => {
  it('reads several ids in one call, to a depth, and says what was cut', async () => {
    const requests = figmaServer();
    const { req } = filesRequest();

    const result = await figma.inspectNode({
      req,
      input: { link: mobileLink, nodeIds: ['1-51', '1:53'], depth: 0, version: '41' },
    });

    expect(requests).toHaveLength(1);
    expect(requests[0].url.searchParams.get('ids')).toBe('1:51,1:53');
    expect(requests[0].url.searchParams.get('depth')).toBe('1');
    expect(requests[0].url.searchParams.get('version')).toBe('41');
    expect(result.cut).toBe(true);
    expect(result.nodes.map((node) => [node.id, node.childIds, node.text])).toEqual([
      ['1:51', ['1:52'], undefined],
      ['1:53', undefined, 'Ship mobile faster'],
    ]);
  });

  it("defaults to the link's node and takes at most 20 ids", async () => {
    figmaServer();
    const { req } = filesRequest();
    const tool = pieceInstanceTools(figma)!.find((item) => item.slug === 'figma_inspectNode')!;

    await expect(figma.inspectNode({ req, input: { link: desktopLink } })).resolves.toMatchObject({
      nodes: [{ id: '1:2', name: 'Desktop' }],
      cut: false,
    });
    expect(
      tool.inputSchema.safeParse({
        link: fileLink,
        nodeIds: Array.from({ length: 21 }, (_, i) => `1:${i}`),
      }).success,
    ).toBe(false);
    await expect(figma.inspectNode({ req, input: { link: fileLink } })).rejects.toThrow(
      /no node-id/,
    );
  });
});

describe('renderPreview', () => {
  it('renders at the scale that keeps the long edge at 1568 px, saves it and shows the model the file', async () => {
    const requests = figmaServer();
    const { req, create } = filesRequest();

    const result = await figma.renderPreview({ req, input: { link: mobileLink } });

    const render = requests.find((request) => request.url.pathname.startsWith('/v1/images/'))!;

    expect(render.url.searchParams.get('ids')).toBe('1:50');
    expect(render.url.searchParams.get('format')).toBe('png');
    expect(render.url.searchParams.get('scale')).toBe('1.931');
    expect(requests.at(-1)?.url.hostname).toBe('cdn.figma.test');
    expect(requests.at(-1)?.headers.get('x-figma-token')).toBeNull();
    expect(requests.at(-1)?.redirect).toBe('error');
    expect(create).toHaveBeenCalledOnce();
    expect(create.mock.calls[0][0]).toMatchObject({
      collection: 'files',
      file: { name: 'Mobile.png', mimetype: 'image/png', data: PNG },
    });
    expect(result).toEqual({
      id: 'saved1',
      filename: 'Mobile.png',
      url: '/api/files/file/Mobile.png',
      mimeType: 'image/png',
      size: PNG.length,
      nodeId: '1:50',
      name: 'Mobile',
      width: 724,
      height: 1568,
      scale: 1.931,
    });

    const tool = pieceInstanceTools(figma)!.find((item) => item.slug === 'figma_renderPreview')!;

    expect(tool.component).toBe('@frogbotai/ui/chat#SavedImageToolRender');
    expect(tool.modelOutput?.(result)).toEqual({
      text: 'Preview of "Mobile" (node 1:50), 724×1568 px, saved as Mobile.png (id saved1).',
      files: ['file:saved1'],
    });
  });

  it('never renders above the scale asked for', async () => {
    const requests = figmaServer();
    const { req } = filesRequest();

    await figma.renderPreview({ req, input: { link: mobileLink, scale: 1 } });

    expect(
      requests
        .find((request) => request.url.pathname.startsWith('/v1/images/'))
        ?.url.searchParams.get('scale'),
    ).toBe('1');
  });

  it('refuses a node too large to preview at 1568 px instead of returning a bigger picture', async () => {
    const requests = figmaServer(({ url }) =>
      url.pathname.endsWith('/nodes')
        ? json({
            name: 'Board',
            nodes: {
              '1:50': {
                document: {
                  id: '1:50',
                  name: 'Board',
                  type: 'SECTION',
                  absoluteBoundingBox: { x: 0, y: 0, width: 400_000, height: 100 },
                },
              },
            },
          })
        : undefined,
    );

    const { req, create } = filesRequest();

    await expect(figma.renderPreview({ req, input: { link: mobileLink } })).rejects.toThrow(
      /too large to preview.*Pick a smaller frame.*#render-failed/,
    );
    expect(requests.map((request) => request.url.pathname)).toEqual([
      `/v1/files/${FILE_KEY}/nodes`,
    ]);
    expect(create).not.toHaveBeenCalled();
  });

  it('checks for a files collection before calling Figma', async () => {
    const requests = figmaServer();
    const { req } = filesRequest({ files: false });

    await expect(figma.renderPreview({ req, input: { link: mobileLink } })).rejects.toThrow(
      /requires a files collection/,
    );
    expect(requests).toHaveLength(0);
  });

  it('reports a failed render', async () => {
    figmaServer(({ url }) =>
      url.pathname.startsWith('/v1/images/')
        ? json({ err: null, images: { '1:50': null } })
        : undefined,
    );

    const { req } = filesRequest();

    await expect(figma.renderPreview({ req, input: { link: mobileLink } })).rejects.toThrow(
      /couldn't render node 1:50.*#render-failed/,
    );
  });
});

describe('exportNodes', () => {
  it("sends every render option and saves one file per node, listing the ones Figma couldn't render", async () => {
    const requests = figmaServer(({ url }) =>
      url.pathname.startsWith('/v1/images/')
        ? json({
            err: null,
            images: { '1:51': 'https://cdn.figma.test/render/logo.svg', '1:52': null },
          })
        : undefined,
    );

    const { req, create } = filesRequest();

    const result = await figma.exportNodes({
      req,
      input: {
        link: mobileLink,
        nodeIds: ['1:51', '1-52'],
        format: 'svg',
        scale: 2,
        svgOutlineText: false,
        svgIncludeId: true,
        svgIncludeNodeId: true,
        svgSimplifyStroke: false,
        useAbsoluteBounds: true,
        contentsOnly: false,
        version: '41',
      },
    });

    expect(Object.fromEntries(requests[0].url.searchParams)).toEqual({
      ids: '1:51,1:52',
      format: 'svg',
      scale: '2',
      svg_outline_text: 'false',
      svg_include_id: 'true',
      svg_include_node_id: 'true',
      svg_simplify_stroke: 'false',
      use_absolute_bounds: 'true',
      contents_only: 'false',
      version: '41',
    });
    expect(create).toHaveBeenCalledOnce();
    expect(result.files).toEqual([
      expect.objectContaining({
        id: 'saved1',
        filename: '1-51.svg',
        mimeType: 'image/svg+xml',
        nodeId: '1:51',
      }),
    ]);
    expect(result.failed).toEqual([
      { nodeId: '1:52', reason: expect.stringContaining("couldn't render node 1:52") },
    ]);
  });

  it('throws when no node renders, and caps a call at 10 nodes', async () => {
    figmaServer(({ url }) =>
      url.pathname.startsWith('/v1/images/') ? json({ err: null, images: {} }) : undefined,
    );

    const { req } = filesRequest();
    const tool = pieceInstanceTools(figma)!.find((item) => item.slug === 'figma_exportNodes')!;

    await expect(figma.exportNodes({ req, input: { link: mobileLink } })).rejects.toThrow(
      /No node exported.*#render-failed/,
    );
    expect(
      tool.inputSchema.safeParse({
        link: fileLink,
        nodeIds: Array.from({ length: 11 }, (_, i) => `1:${i}`),
      }).success,
    ).toBe(false);
  });

  it("turns Figma's render error into a linked error", async () => {
    figmaServer(({ url }) =>
      url.pathname.startsWith('/v1/images/')
        ? json({ err: 'Render timeout', images: {} })
        : undefined,
    );

    const { req } = filesRequest();

    await expect(figma.exportNodes({ req, input: { link: mobileLink } })).rejects.toThrow(
      /Render timeout.*#render-failed/,
    );
  });
});

describe('exportImageFills', () => {
  it('saves the original hero photo of the mobile frame, and not the desktop one', async () => {
    const requests = figmaServer();
    const { req, create } = filesRequest();

    const result = await figma.exportImageFills({ req, input: { link: mobileLink } });

    const nodes = requests.find((request) => request.url.pathname.endsWith('/nodes'))!;

    expect(nodes.url.searchParams.has('depth')).toBe(false);
    expect(requests.map((request) => request.url.pathname)).toEqual([
      `/v1/files/${FILE_KEY}/nodes`,
      `/v1/files/${FILE_KEY}/images`,
      '/fill/heroMobile.jpg',
    ]);
    expect(create).toHaveBeenCalledOnce();
    expect(result).toEqual({
      files: [
        {
          id: 'saved1',
          filename: 'Hero-heroMobi.jpg',
          url: '/api/files/file/Hero-heroMobi.jpg',
          mimeType: 'image/jpeg',
          size: 7,
          imageRef: 'heroMobile00ref',
          nodeId: '1:54',
        },
      ],
      failed: [],
    });
  });

  it('skips images on hidden layers and hidden fills', async () => {
    figmaServer(({ url }) =>
      url.pathname.endsWith('/nodes')
        ? json({
            name: 'Landing',
            nodes: {
              '8:1': {
                document: {
                  id: '8:1',
                  name: 'Frame',
                  type: 'FRAME',
                  children: [
                    {
                      id: '8:2',
                      name: 'Old hero',
                      type: 'RECTANGLE',
                      visible: false,
                      fills: [{ type: 'IMAGE', imageRef: 'heroDesktop0ref' }],
                    },
                    {
                      id: '8:3',
                      name: 'Photo',
                      type: 'RECTANGLE',
                      fills: [
                        { type: 'IMAGE', imageRef: 'heroDesktop0ref', visible: false },
                        { type: 'IMAGE', imageRef: 'heroMobile00ref' },
                      ],
                    },
                  ],
                },
              },
            },
          })
        : undefined,
    );

    const { req } = filesRequest();

    const result = await figma.exportImageFills({
      req,
      input: { link: `${fileLink}?node-id=8-1` },
    });

    expect(result.files.map((file) => [file.nodeId, file.imageRef])).toEqual([
      ['8:3', 'heroMobile00ref'],
    ]);
  });

  it('lists images past the per-call limit and ones Figma has no file for', async () => {
    const fills = Array.from({ length: downloadLimits.files + 1 }, (_, i) => ({
      id: `5:${i}`,
      name: `Photo ${i}`,
      type: 'RECTANGLE',
      fills: [{ type: 'IMAGE', imageRef: `ref${i}` }],
    }));

    figmaServer(({ url }) => {
      if (url.pathname.endsWith('/nodes')) {
        return json({
          name: 'Landing',
          nodes: {
            '5:0': { document: { id: '5:0', name: 'Grid', type: 'FRAME', children: fills } },
          },
        });
      }

      if (url.pathname.endsWith('/images')) {
        return json({
          meta: {
            images: Object.fromEntries(
              fills.map((_, i) => [
                `ref${i}`,
                i === 0 ? null : `https://cdn.figma.test/fill/${i}.jpg`,
              ]),
            ),
          },
        });
      }

      return undefined;
    });

    const { req, create } = filesRequest();

    const result = await figma.exportImageFills({
      req,
      input: { link: `${fileLink}?node-id=5-0` },
    });

    expect(create).toHaveBeenCalledTimes(downloadLimits.files - 1);
    expect(result.failed).toEqual([
      { nodeId: '5:0', imageRef: 'ref0', reason: 'Figma has no file for image ref0.' },
      {
        nodeId: `5:${downloadLimits.files}`,
        imageRef: `ref${downloadLimits.files}`,
        reason: expect.stringContaining('Over the 10 images'),
      },
    ]);
  });
});

describe('downloads', () => {
  it('refuse a non-https link and an image over the byte cap', async () => {
    const { req } = filesRequest();

    figmaServer(({ url }) =>
      url.pathname.startsWith('/v1/images/')
        ? json({
            err: null,
            images: {
              '1:51': 'http://cdn.figma.test/a.png',
              '1:53': 'https://cdn.figma.test/big.png',
              '1:54': 'https://cdn.figma.test/ok.png',
            },
          })
        : url.pathname === '/big.png'
          ? new Response(PNG, { headers: { 'content-length': String(downloadLimits.bytes + 1) } })
          : undefined,
    );

    const result = await figma.exportNodes({
      req,
      input: { link: mobileLink, nodeIds: ['1:51', '1:53', '1:54'] },
    });

    expect(result.files.map((file) => file.nodeId)).toEqual(['1:54']);
    expect(result).toMatchObject({
      failed: [
        { nodeId: '1:51', reason: expect.stringContaining('not plain https') },
        { nodeId: '1:53', reason: expect.stringContaining('larger than 50 MB') },
      ],
    });
  });

  it('stop reading a stream that grows past the byte cap', async () => {
    const { req } = filesRequest();

    downloadLimits.bytes = 4;
    figmaServer();

    await expect(figma.renderPreview({ req, input: { link: mobileLink } })).rejects.toThrow(
      /larger than .* MB.*#download-failed/,
    );
  });
});
