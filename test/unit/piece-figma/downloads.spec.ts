import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

import { createFigma } from '../../../packages/pieces/piece-figma/src/index.js';
import { figmaServer, FILE_KEY, filesRequest, json, PNG } from './transport.js';

const figma = createFigma({ auth: { accessToken: 'figd_personal' } });
const link = `https://www.figma.com/design/${FILE_KEY}/x?node-id=1-50`;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function cutStream(): Response {
  let sent = false;

  return new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent) {
          controller.error(new TypeError('terminated'));
        } else {
          sent = true;
          controller.enqueue(PNG);
        }
      },
    }),
  );
}

describe('renderPreview bounds', () => {
  it('renders the node box, so a drop shadow cannot push the PNG past 1568 px', async () => {
    const requests = figmaServer(({ url }) =>
      url.pathname.endsWith('/nodes')
        ? json({
            name: 'Landing',
            version: '42',
            nodes: {
              '1:2': {
                document: {
                  id: '1:2',
                  name: 'Card',
                  type: 'FRAME',
                  absoluteBoundingBox: { x: 0, y: 0, width: 1568, height: 800 },
                  absoluteRenderBounds: { x: -80, y: -40, width: 1728, height: 960 },
                  effects: [{ type: 'DROP_SHADOW', radius: 80, visible: true }],
                },
              },
            },
          })
        : undefined,
    );

    const { req } = filesRequest();

    const result = await figma.renderPreview({
      req,
      input: { link: `https://www.figma.com/design/${FILE_KEY}/x?node-id=1-2` },
    });

    const render = requests.find((request) => request.url.pathname.startsWith('/v1/images/'))!;

    expect(render.url.searchParams.get('use_absolute_bounds')).toBe('true');
    expect(render.url.searchParams.get('scale')).toBe('1');
    expect([result.width, result.height]).toEqual([1568, 800]);
  });
});

describe('a download cut mid-stream', () => {
  it('is listed in exportNodes failed, and the other nodes still save', async () => {
    figmaServer(({ url }) => (url.pathname === '/render/1-53.png' ? cutStream() : undefined));
    const { req, create } = filesRequest();

    const result = await figma.exportNodes({
      req,
      input: { link, nodeIds: ['1:51', '1:53', '1:54'] },
    });

    expect(create).toHaveBeenCalledTimes(2);
    expect(result.files.map((file) => file.nodeId)).toEqual(['1:51', '1:54']);
    expect(result.failed).toMatchObject([
      { nodeId: '1:53', reason: expect.stringContaining('stopped partway') },
    ]);
  });

  it('is listed in exportImageFills failed, and the other images still save', async () => {
    figmaServer(({ url }) => (url.pathname === '/fill/heroMobile.jpg' ? cutStream() : undefined));
    const { req, create } = filesRequest();

    const result = await figma.exportImageFills({
      req,
      input: { link: `https://www.figma.com/design/${FILE_KEY}/x`, nodeIds: ['1:2', '1:50'] },
    });

    expect(create).toHaveBeenCalledTimes(1);
    expect(result.files.map((file) => file.imageRef)).toEqual(['heroDesktop0ref']);
    expect(result.failed).toMatchObject([{ imageRef: 'heroMobile00ref' }]);
  });

  it('fails renderPreview with the linked download error', async () => {
    figmaServer(({ url }) => (url.pathname.startsWith('/render/') ? cutStream() : undefined));
    const { req } = filesRequest();

    await expect(figma.renderPreview({ req, input: { link } })).rejects.toThrow(
      /stopped partway.*#download-failed/,
    );
  });
});
