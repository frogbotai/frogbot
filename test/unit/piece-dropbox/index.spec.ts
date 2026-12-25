import type { FrogBotRequest } from 'frogbot';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

import { pieceFactoryDefinition } from '../../../packages/frogbot/src/pieces/definePiece.js';
import {
  createDropbox,
  dropboxAuth,
  dropboxOAuth,
  dropboxScopes,
} from '../../../packages/pieces/piece-dropbox/src/index.js';

const auth = { accessToken: 'dropbox-access' };
const file = {
  '.tag': 'file',
  id: 'id:file',
  name: 'report.txt',
  path_display: '/report.txt',
};

const folder = {
  '.tag': 'folder',
  id: 'id:folder',
  name: 'Folder',
  path_display: '/Folder',
};

type CapturedRequest = {
  url: URL;
  method: string;
  headers: Headers;
  body: Buffer;
  redirect?: RequestRedirect;
};

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function requestFixture(
  route: (request: CapturedRequest) => Response | Promise<Response> = () => json(file),
) {
  const requests: CapturedRequest[] = [];

  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (url, options) => {
      const request = {
        url: new URL(url instanceof Request ? url.url : String(url)),
        method: options?.method ?? 'GET',
        headers: new Headers(options?.headers),
        body: Buffer.from(await new Response(options?.body).arrayBuffer()),
        redirect: options?.redirect,
      };

      requests.push(request);

      return route(request);
    }),
  );

  return requests;
}

function requestFixtures(stored: Uint8Array | string = 'uploaded') {
  const storageHandler = (_req: unknown, { doc }: { doc: { id: string } }) =>
    doc.id === 'source'
      ? new Response(typeof stored === 'string' ? stored : new Uint8Array(stored))
      : undefined;

  const findByID = vi.fn().mockResolvedValue({
    id: 'source',
    url: '/api/files/source/report.txt',
    filename: 'report.txt',
    mimeType: 'text/plain',
  });

  const create = vi.fn().mockResolvedValue({ id: 'saved', url: '/api/files/saved/report.txt' });
  const req: FrogBotRequest = {
    url: 'https://app.test/api',
    headers: new Headers({ authorization: 'Bearer local', cookie: 'session=private' }),
    user: null,
    frogbot: {
      config: {
        files: { slug: 'files' },
        _internal: {
          payloadConfig: Promise.resolve({
            serverURL: 'https://app.test',
            collections: [{ slug: 'files', upload: { handlers: [storageHandler] } }],
          }),
        },
      },
      findByID,
      create,
      createRequest: () => Promise.resolve(req),
      connections: { resolvePieceCredential: vi.fn().mockResolvedValue({ auth, key: {} }) },
    },
  } as unknown as FrogBotRequest;

  return { req, findByID, create };
}

function request(stored?: Uint8Array): FrogBotRequest {
  return requestFixtures(stored).req;
}

afterEach(() => vi.unstubAllGlobals());

describe('native Dropbox contract', () => {
  it('tells the model how to point at the file to upload', () => {
    const upload = pieceFactoryDefinition(createDropbox).actions.find(
      ({ slug }) => slug === 'uploadFile',
    );

    expect(z.toJSONSchema(upload!.input)).toMatchObject({
      properties: { file: { description: expect.stringContaining('asset:12') } },
    });
  });

  it('declares the exact OAuth recipe and executes stored-token and account mapping', async () => {
    const definition = pieceFactoryDefinition(createDropbox);
    const requests = requestFixture(() =>
      json({
        account_id: 'dbid:account',
        name: { display_name: 'Ada Lovelace' },
        email: 'ada@example.com',
      }),
    );

    const client = await createDropbox({ auth }).client({ req: request() });

    expect(definition.oauth).toBe(dropboxOAuth);
    expect(dropboxOAuth).toMatchObject({
      authorizationUrl: 'https://www.dropbox.com/oauth2/authorize',
      tokenUrl: 'https://api.dropboxapi.com/oauth2/token',
      scopes: { catalog: dropboxScopes },
      pkce: true,
      params: { token_access_type: 'offline' },
    });
    expect(
      dropboxOAuth.toAuth({ tokens: { access_token: 'stored', refresh_token: 'refresh' } }),
    ).toEqual({ accessToken: 'stored' });
    await expect(
      dropboxOAuth.account({ tokens: { access_token: 'stored' }, client, req: request() }),
    ).resolves.toEqual({
      id: 'dbid:account',
      label: 'Ada Lovelace',
      email: 'ada@example.com',
    });
    expect(requests[0]?.url.pathname).toBe('/2/users/get_current_account');
    expect(requests[0]?.headers.get('authorization')).toBe('Bearer dropbox-access');
    expect(dropboxAuth.safeParse({ accessToken: '' }).success).toBe(false);
  });

  it('executes every action through the controlled Dropbox transport', async () => {
    const requests = requestFixture(({ url }) => {
      if (url.pathname.endsWith('/get_temporary_link')) {
        return json({ metadata: file, link: 'https://dropbox.test/file' });
      }

      if (url.pathname.endsWith('/create_folder_v2')) return json({ metadata: folder });
      if (
        url.pathname.endsWith('/copy_v2') ||
        url.pathname.endsWith('/move_v2') ||
        url.pathname.endsWith('/delete_v2')
      ) {
        return json({ metadata: file });
      }

      if (url.pathname.endsWith('/list_folder')) {
        return json({ entries: [], cursor: 'list', has_more: false });
      }

      if (url.pathname.endsWith('/search_v2')) return json({ matches: [], has_more: false });
      if (url.pathname.endsWith('/download')) {
        return new Response('downloaded', { headers: { 'content-type': 'text/plain' } });
      }

      return json(file);
    });

    const dropbox = createDropbox({ auth });
    const { req, findByID, create } = requestFixtures();
    const results = await Promise.all([
      dropbox.searchFiles({ req, input: { query: 'report' } }),
      dropbox.createTextFile({ req, input: { path: '/text.txt', text: 'text' } }),
      dropbox.uploadFile({ req, input: { path: '/upload.txt', file: 'source' } }),
      dropbox.downloadFile({ req, input: { path: '/report.txt' } }),
      dropbox.getTemporaryLink({ req, input: { path: '/report.txt' } }),
      dropbox.deleteFile({ req, input: { path: '/report.txt' } }),
      dropbox.moveFile({ req, input: { fromPath: '/a', toPath: '/b' } }),
      dropbox.copyFile({ req, input: { fromPath: '/a', toPath: '/b' } }),
      dropbox.createFolder({ req, input: { path: '/folder' } }),
      dropbox.deleteFolder({ req, input: { path: '/folder' } }),
      dropbox.moveFolder({ req, input: { fromPath: '/a', toPath: '/b' } }),
      dropbox.copyFolder({ req, input: { fromPath: '/a', toPath: '/b' } }),
      dropbox.listFolder({ req, input: { path: '' } }),
      dropbox.customApiCall({
        req,
        input: {
          method: 'POST',
          path: '/files/delete_v2',
          body: { path: '/a' },
        },
      }),
    ]);

    expect(results).toHaveLength(14);
    expect(findByID).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'files', overrideAccess: false, req }),
    );
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'files', overrideAccess: false, req }),
    );
    expect(requests.some(({ url }) => url.origin === 'https://app.test')).toBe(false);
    expect(
      requests
        .filter(({ url }) => url.pathname.endsWith('/upload'))
        .map(({ body }) => body.toString()),
    ).toContain('uploaded');
    expect(requests.some(({ url }) => url.pathname.endsWith('/download'))).toBe(true);

    const custom = requests.filter(({ redirect }) => redirect === 'manual');

    expect(custom).toHaveLength(1);
    expect(custom[0]?.url.href).toBe('https://api.dropboxapi.com/2/files/delete_v2');
    expect(custom[0]?.headers.get('authorization')).toBe('Bearer dropbox-access');
    expect(JSON.parse(custom[0]?.body.toString() ?? '')).toEqual({ path: '/a' });
    expect(results[13]).toEqual({
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: { metadata: file },
    });
  });
});

describe('Dropbox transport details', () => {
  it('encodes non-ASCII Dropbox content arguments and sends file bytes', async () => {
    const requests = requestFixture();

    const dropbox = createDropbox({ auth });

    await dropbox.uploadFile({
      req: request(new Uint8Array([0, 255])),
      input: { path: '/café.bin', file: 'source' },
    });

    const upload = requests.find((item) => item.url.pathname.endsWith('/upload'));

    expect(upload?.headers.get('dropbox-api-arg')).toContain('/caf\\u00e9.bin');
    expect(upload?.body).toEqual(Buffer.from([0, 255]));
  });

  it('downloads a path with non-ASCII characters', async () => {
    const requests = requestFixture(() => new Response('text'));

    await createDropbox({ auth }).downloadFile({ req: request(), input: { path: '/日本.txt' } });

    expect(requests[0]?.url.href).toBe('https://content.dropboxapi.com/2/files/download');
    expect(requests[0]?.headers.get('dropbox-api-arg')).toBe('{"path":"/\\u65e5\\u672c.txt"}');
  });

  it('stores downloaded bytes through the access-checked files collection', async () => {
    requestFixture(() =>
      Promise.resolve(
        new Response(new Uint8Array([0, 255]), {
          headers: { 'content-type': 'application/octet-stream' },
        }),
      ),
    );

    const dropbox = createDropbox({ auth });
    const { req, create } = requestFixtures();

    await expect(dropbox.downloadFile({ req, input: { path: '/binary.dat' } })).resolves.toEqual({
      file: {
        id: 'saved',
        filename: 'binary.dat',
        mimeType: 'application/octet-stream',
        size: 2,
        url: '/api/files/saved/report.txt',
      },
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'files',
        overrideAccess: false,
        req,
        file: expect.objectContaining({ data: Buffer.from([0, 255]) }),
      }),
    );
  });

  it('follows list pages and polling cursor pages', async () => {
    let continuation = 0;
    const requests = requestFixture(({ url }) => {
      if (url.pathname.endsWith('/get_latest_cursor')) return json({ cursor: 'initial' });
      if (url.pathname.endsWith('/continue')) {
        continuation += 1;

        return json({
          entries: continuation === 1 ? [folder] : [],
          cursor: `cursor-${continuation}`,
          has_more: continuation === 1,
        });
      }

      return json({ entries: [file], cursor: 'first', has_more: true });
    });

    const dropbox = createDropbox({ auth });
    const req = request();
    const client = await dropbox.client({ req });
    const trigger = dropbox.triggers.newFolder;

    expect(trigger.type).toBe('polling');
    await expect(dropbox.listFolder({ req, input: { path: '' } })).resolves.toEqual({
      entries: [file, folder],
      cursor: 'cursor-2',
    });

    continuation = 0;

    await expect(
      trigger.run({ client, req, input: { path: '', recursive: false }, options: {} }),
    ).resolves.toEqual({
      events: [],
      cursor: 'initial',
    });
    await expect(
      trigger.run({
        client,
        req,
        input: { path: '', recursive: false },
        options: {},
        cursor: 'initial',
      }),
    ).resolves.toEqual({ events: [folder], cursor: 'cursor-2' });
    expect(requests.filter((item) => item.url.pathname.endsWith('/continue'))).toHaveLength(4);
  });

  it.each([
    'https://attacker.test/2/files/list_folder',
    '//attacker.test/2/files/list_folder',
    'http://api.dropboxapi.com/2/files/list_folder',
    'https://api.dropboxapi.com@attacker.test/2/files/list_folder',
    'https://user:password@api.dropboxapi.com/2/files/list_folder',
    'https://api.dropboxapi.com/1/files/list_folder',
    '/2/../oauth2/token',
    '/files/list_folder#fragment',
  ])('rejects unsafe custom URL %s before authorization leaves the process', async (path) => {
    const requests = requestFixture();
    const dropbox = createDropbox({ auth });

    await expect(
      dropbox.customApiCall({ req: request(), input: { method: 'POST', path } }),
    ).rejects.toThrow('custom API path must be relative to the Dropbox API');
    expect(requests).toEqual([]);
  });

  it.each(['Authorization', 'Cookie', 'Host', 'Proxy-Authorization'])(
    'rejects reserved custom header %s',
    async (name) => {
      const requests = requestFixture();
      const dropbox = createDropbox({ auth });

      await expect(
        dropbox.customApiCall({
          req: request(),
          input: { method: 'POST', path: '/files/list_folder', headers: { [name]: 'bad' } },
        }),
      ).rejects.toThrow(`cannot set the '${name}' header`);
      expect(requests).toEqual([]);
    },
  );
});
