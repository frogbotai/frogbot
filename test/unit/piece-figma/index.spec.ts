import { readFileSync } from 'node:fs';

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

vi.mock(
  'frogbot/pieces/test',
  () => import('../../../packages/frogbot/src/exports/pieces-test.js'),
);

import { pieceConformance } from 'frogbot/pieces/test';

import {
  pieceFactoryDefinition,
  pieceInstanceTools,
} from '../../../packages/frogbot/src/pieces/definePiece.js';
import {
  FigmaClient,
  figmaDocsLink,
  FigmaError,
  type FigmaErrorReason,
} from '../../../packages/pieces/piece-figma/src/client.js';
import {
  createFigma,
  figmaActions,
  figmaOAuth,
  figmaScopes,
} from '../../../packages/pieces/piece-figma/src/index.js';
import { parseFigmaLink } from '../../../packages/pieces/piece-figma/src/links.js';
import { headingAnchors } from '../../../scripts/lib/markdown.mjs';
import { connectionSetup, definition } from '../frogbot/connections/oauth/fixtures.js';
import { figmaServer, FILE_KEY, filesRequest, json } from './transport.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Figma piece contract', () => {
  it('lists six actions, two of them read-only, and no triggers', () => {
    const definition = pieceFactoryDefinition(createFigma);
    const tools = pieceInstanceTools(createFigma({ auth: { accessToken: 'token' } }))!;

    expect(definition.actions.map((action) => action.slug)).toEqual(figmaActions);
    expect(definition.triggers ?? []).toEqual([]);
    expect(definition.icon).toBe('brand-figma');
    expect(tools.map((tool) => tool.slug)).toEqual(figmaActions.map((slug) => `figma_${slug}`));

    for (const action of definition.actions.filter((item) => item.slug !== 'customApiCall')) {
      const reads = action.slug === 'findFrame' || action.slug === 'inspectNode';

      expect(action.label).toBeDefined();
      expect(action.summary).toBeDefined();
      expect(action.annotations?.readOnlyHint === true).toBe(reads);
      expect(action.description).toContain('about 20 Tier-1 calls a month');
    }
  });

  it('declares the OAuth recipe Figma needs, asking only for file_content:read', () => {
    expect(pieceFactoryDefinition(createFigma).oauth).toBe(figmaOAuth);
    expect(figmaOAuth).toMatchObject({
      authorizationUrl: 'https://www.figma.com/oauth',
      tokenUrl: 'https://api.figma.com/v1/oauth/token',
      tokenEndpointAuthMethod: 'client_secret_basic',
      pkce: true,
      scopes: { catalog: figmaScopes, defaults: ['file_content:read'] },
    });
    expect('account' in figmaOAuth).toBe(false);
    expect(figmaOAuth.toAuth({ tokens: { access_token: 'figu_x', refresh_token: 'r' } })).toEqual({
      accessToken: 'figu_x',
      refreshToken: 'r',
      tokenType: 'oauth',
    });
  });

  it('sends a personal token as X-Figma-Token and an OAuth token as a bearer token', () => {
    const personal = new Headers();
    const oauth = new Headers();

    new FigmaClient({ accessToken: 'figd_p' }).authorize(personal);
    new FigmaClient({ accessToken: 'figu_o', tokenType: 'oauth' }).authorize(oauth);

    expect([...personal]).toEqual([['x-figma-token', 'figd_p']]);
    expect([...oauth]).toEqual([['authorization', 'Bearer figu_o']]);
  });

  it('reads with a signed-in account through its bearer token', async () => {
    const requests = figmaServer();
    const { req } = filesRequest({ auth: { accessToken: 'figu_o', tokenType: 'oauth' } });

    await createFigma({}).findFrame({
      req,
      input: { link: `https://www.figma.com/design/${FILE_KEY}/x?node-id=1-50` },
    });

    expect(requests[0].headers.get('authorization')).toBe('Bearer figu_o');
    expect(requests[0].headers.get('x-figma-token')).toBeNull();
  });
});

describe('conformance', () => {
  it('passes against the recorded Figma responses', async () => {
    figmaServer(({ url }) =>
      url.pathname === '/v1/me'
        ? json({ id: '1', handle: 'Ada', email: 'ada@example.com' })
        : undefined,
    );

    const mobile = `https://www.figma.com/design/${FILE_KEY}/Landing?node-id=1-50`;
    const saves = /requires a files collection/;

    await expect(
      pieceConformance(createFigma, {
        factoryOptions: { auth: { accessToken: 'figd_personal' } },
        oauth: true,
        triggers: [],
        actions: [
          {
            slug: 'findFrame',
            input: { link: mobile, depth: 0 },
            expect: {
              result: {
                kind: 'frame',
                fileKey: FILE_KEY,
                fileName: 'Landing',
                version: '42',
                frame: { id: '1:50', name: 'Mobile', type: 'FRAME', width: 375, height: 812 },
                inspection: {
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
                  childIds: ['1:51', '1:53', '1:54'],
                },
                cut: true,
              },
            },
          },
          {
            slug: 'inspectNode',
            input: { link: mobile, nodeIds: ['1:53'], depth: 0 },
            expect: {
              result: {
                fileKey: FILE_KEY,
                fileName: 'Landing',
                version: '42',
                nodes: [
                  {
                    id: '1:53',
                    name: 'Headline',
                    type: 'TEXT',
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
                ],
                cut: false,
              },
            },
          },
          { slug: 'renderPreview', input: { link: mobile }, expect: { error: saves } },
          { slug: 'exportNodes', input: { link: mobile }, expect: { error: saves } },
          { slug: 'exportImageFills', input: { link: mobile }, expect: { error: saves } },
          {
            slug: 'customApiCall',
            input: { method: 'GET', path: '/v1/me' },
            expect: {
              result: {
                status: 200,
                headers: { 'content-type': 'application/json' },
                body: { id: '1', handle: 'Ada', email: 'ada@example.com' },
              },
            },
          },
        ],
      }),
    ).resolves.toBeUndefined();
  });
});

describe('OAuth refresh', () => {
  it('posts only the refresh token to Figma, with the app as basic auth, once for concurrent calls', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(json({ access_token: 'fresh', expires_in: 7_776_000 })),
    );

    vi.stubGlobal('fetch', fetch);

    const { api, piece, req } = await connectionSetup({
      ...definition,
      oauth: {
        ...definition.oauth,
        tokenEndpointAuthMethod: 'client_secret_basic',
        refresh: figmaOAuth.refresh,
      },
    });

    const results = await Promise.all(
      Array.from({ length: 6 }, () => api.resolvePieceCredential({ piece, req })),
    );

    expect(results.map(({ auth }) => auth)).toEqual(
      Array.from({ length: 6 }, () => ({ token: 'fresh' })),
    );
    expect(fetch).toHaveBeenCalledOnce();

    const [url, init] = fetch.mock.calls[0];
    const headers = new Headers(init?.headers);

    expect(String(url)).toBe('https://api.figma.com/v1/oauth/refresh');
    expect(init?.method).toBe('POST');
    expect(init?.redirect).toBe('error');
    expect(headers.get('authorization')).toBe(
      `Basic ${Buffer.from('client:secret').toString('base64')}`,
    );
    expect(String(init?.body)).toBe('refresh_token=refresh');

    const row = await (
      await api.store
    ).get({ owner: { id: 'owner', collection: 'users' }, piece: 'example' });

    expect(row?.credential).toMatchObject({
      access_token: 'fresh',
      refresh_token: 'refresh',
    });
  });

  it('form-encodes the client id and secret for basic auth, as the token exchange does', async () => {
    const app = { clientId: 'client id', clientSecret: "s3cr*t!(x)'~" };
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(json({ access_token: 'fresh', expires_in: 60 })),
    );

    vi.stubGlobal('fetch', fetch);

    await figmaOAuth.refresh({
      tokens: { access_token: 'old', refresh_token: 'r' },
      req: { headers: new Headers() } as never,
      app,
    });

    expect(new Headers(fetch.mock.calls[0][1]?.headers).get('authorization')).toBe(
      `Basic ${Buffer.from('client+id:s3cr*t%21%28x%29%27%7E').toString('base64')}`,
    );
  });

  it('fails without a refresh token or with a refused refresh', async () => {
    const app = { clientId: 'client', clientSecret: 'secret' };
    const req = { headers: new Headers() } as never;

    await expect(figmaOAuth.refresh({ tokens: { access_token: 'a' }, req, app })).rejects.toThrow(
      /no refresh token/,
    );

    vi.stubGlobal('fetch', () => Promise.resolve(json({ error: true }, 400)));

    await expect(
      figmaOAuth.refresh({ tokens: { access_token: 'a', refresh_token: 'r' }, req, app }),
    ).rejects.toThrow(/refresh failed \(400\)/);
  });
});

describe('links', () => {
  it.each(['file', 'design', 'board', 'proto', 'slides', 'deck', 'make', 'site'])(
    'reads a /%s/ link',
    (kind) => {
      expect(
        parseFigmaLink(`https://www.figma.com/${kind}/${FILE_KEY}/Name?node-id=12-34`),
      ).toEqual({ fileKey: FILE_KEY, nodeId: '12:34' });
    },
  );

  it('reads a branch, a bare key, figma.com without www, and compound instance ids', () => {
    expect(
      parseFigmaLink(`https://figma.com/design/${FILE_KEY}/branch/Br4nch/Name?node-id=1-2`),
    ).toEqual({ fileKey: 'Br4nch', nodeId: '1:2' });
    expect(parseFigmaLink(` ${FILE_KEY} `)).toEqual({ fileKey: FILE_KEY });
    expect(
      parseFigmaLink(`https://www.figma.com/design/${FILE_KEY}/N?node-id=I5-6%3B7-8&t=x-1`),
    ).toEqual({ fileKey: FILE_KEY, nodeId: 'I5:6;7:8' });
  });

  it.each([
    ['another host', `https://figma.evil.test/design/${FILE_KEY}/N`, /not a figma.com link/],
    ['http', `http://www.figma.com/design/${FILE_KEY}/N`, /not a figma.com link/],
    ['credentials', `https://user:pass@www.figma.com/design/${FILE_KEY}/N`, /username or password/],
    ['a team page', 'https://www.figma.com/files/team/123/Team', /not to a file/],
    ['a community page', `https://www.figma.com/community/file/${FILE_KEY}`, /not to a file/],
    ['text', 'the mobile frame', /not a Figma link or file key/],
    [
      'a bad node id',
      `https://www.figma.com/design/${FILE_KEY}/N?node-id=1-2%3Cscript`,
      /not a Figma node id/,
    ],
  ])('refuses %s with a clear error', (_, link, message) => {
    expect(() => parseFigmaLink(link)).toThrow(message);
    expect(() => parseFigmaLink(link)).toThrow(FigmaError);
  });
});

describe('errors', () => {
  const figma = createFigma({ auth: { accessToken: 'token' } });
  const link = `https://www.figma.com/design/${FILE_KEY}/N?node-id=1-50`;

  async function failWith(response: Response) {
    figmaServer(() => response);
    const { req } = filesRequest();

    return figma.findFrame({ req, input: { link } }).then(
      () => {
        throw new Error('expected a failure');
      },
      (error: unknown) => error as FigmaError,
    );
  }

  it.each([
    [
      400,
      { status: 400, err: 'Invalid parameter: depth' },
      'bad-request',
      /Invalid parameter: depth/,
    ],
    [403, { status: 403, err: 'Invalid token' }, 'no-access', /file_content:read/],
    [404, { status: 404, err: 'Not found' }, 'not-found', /Check the link/],
    [500, { status: 500, err: 'Render timeout' }, 'render-failed', /smaller node/],
  ] as const)('%i says what to do and links its docs', async (status, body, reason, message) => {
    const error = await failWith(json(body, status));

    expect(error).toBeInstanceOf(FigmaError);
    expect(error.reason).toBe(reason);
    expect(error.status).toBe(status);
    expect(error.message).toMatch(message);
    expect(error.message).toContain(figmaDocsLink(reason));
  });

  it('a 429 reads Retry-After, the plan tier and the limit type', async () => {
    const error = await failWith(
      json({ status: 429, err: 'Rate limit exceeded' }, 429, {
        'retry-after': '45',
        'x-figma-plan-tier': 'pro',
        'x-figma-rate-limit-type': 'high',
      }),
    );

    expect(error.reason).toBe('rate-limited');
    expect(error.message).toMatch(/plan tier pro, limit type high.*Retry in 45 seconds/);
  });

  it('a monthly 429 says it needs a Full or Dev seat and links the upgrade', async () => {
    const error = await failWith(
      json({ status: 429 }, 429, {
        'retry-after': String(20 * 86_400),
        'x-figma-plan-tier': 'starter',
        'x-figma-rate-limit-type': 'low',
        'x-figma-upgrade-link': 'https://www.figma.com/upgrade',
      }),
    );

    expect(error.reason).toBe('seat-limit');
    expect(error.message).toMatch(
      /monthly limit.*Full or Dev seat: https:\/\/www\.figma\.com\/upgrade.*20 days/,
    );
    expect(error.message).toContain(figmaDocsLink('seat-limit'));
  });

  it('a View or Collab seat out of its monthly calls near the reset still hears about seats', async () => {
    const error = await failWith(
      json({ status: 429 }, 429, {
        'retry-after': '43200',
        'x-figma-rate-limit-type': 'low',
        'x-figma-upgrade-link': 'https://www.figma.com/upgrade',
      }),
    );

    expect(error.reason).toBe('seat-limit');
    expect(error.message).toMatch(/Full or Dev seat: https:\/\/www\.figma\.com\/upgrade.*12 hours/);
  });

  it('every error links a heading that exists in the Figma docs page', () => {
    const anchors = headingAnchors(readFileSync('docs/pieces/figma.mdx', 'utf8'));
    const reasons: FigmaErrorReason[] = [
      'bad-request',
      'no-access',
      'not-found',
      'render-failed',
      'rate-limited',
      'seat-limit',
      'download-failed',
      'failed',
    ];

    for (const reason of reasons) {
      const anchor = new URL(figmaDocsLink(reason)).hash.slice(1);

      expect(anchors.has(anchor), `${reason} links #${anchor}`).toBe(true);
    }
  });
});
