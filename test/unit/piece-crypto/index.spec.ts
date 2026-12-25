import { generateKeyPairSync, verify } from 'node:crypto';

import { decrypt, generateKey, readMessage, readPrivateKey } from 'openpgp';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../packages/frogbot/src/getFrogBot.js', () => ({
  createDefaultRequest: vi.fn(),
}));

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

import {
  pieceFactoryDefinition,
  pieceInstanceTools,
} from '../../../packages/frogbot/src/pieces/definePiece.js';
import { createCrypto } from '../../../packages/pieces/piece-crypto/src/index.js';

const crypto = createCrypto();
const req = {} as never;

function fileRequest(findByID: unknown, create: unknown, signal?: AbortSignal) {
  const request: Record<string, unknown> = {
    url: 'https://app.test/action',
    headers: new Headers({ authorization: 'Bearer token', cookie: 'session=private' }),
    signal,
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
      createRequest: () => Promise.resolve(request),
    },
  };

  return request as never;
}

const storageHandler = (_req: unknown, { doc }: { doc: { id: string } }) =>
  doc.id === 'source-file' ? new Response('controlled input') : undefined;

afterEach(() => vi.unstubAllGlobals());

describe('crypto', () => {
  it('exposes every registered upstream action under semantic names', () => {
    const actions = [
      'hashText',
      'generateHmac',
      'generateRsaSignature',
      'generatePassword',
      'decodeBase64',
      'encodeBase64',
      'encryptFile',
    ];

    expect(pieceFactoryDefinition(createCrypto).actions.map(({ slug }) => slug)).toEqual(actions);
    expect(pieceInstanceTools(crypto)?.map(({ slug }) => slug)).toEqual(
      actions.map((slug) => `crypto_${slug}`),
    );
    expect(crypto.triggers).toEqual({});
  });

  it('hashes, signs, and encodes controlled text', async () => {
    await expect(
      crypto.hashText({ input: { method: 'sha256', text: 'FrogBot' }, req }),
    ).resolves.toBe('5e59dc5bf59d190e031c674917044cb272072e6ab2f3d03579436614f0a32f8a');
    await expect(
      crypto.generateHmac({
        input: {
          secretKey: 'secret',
          secretKeyEncoding: 'utf-8',
          method: 'sha256',
          text: 'FrogBot',
          outputEncoding: 'hex',
        },
        req,
      }),
    ).resolves.toBe('9414f192831ab43fe4e864999481c402dc4a5388dee09382242b95bff494c7e6');
    await expect(crypto.encodeBase64({ input: { text: 'FrogBot' }, req })).resolves.toBe(
      'RnJvZ0JvdA==',
    );
    await expect(crypto.decodeBase64({ input: { text: 'RnJvZ0JvdA==' }, req })).resolves.toBe(
      'FrogBot',
    );
  });

  it('generates passwords from the selected character set', async () => {
    const password = await crypto.generatePassword({
      input: { length: 128, characterSet: 'alphanumeric' },
      req,
    });

    expect(password).toHaveLength(128);
    expect(password).toMatch(/^[a-zA-Z0-9]+$/);
  });

  it('generates a verifiable RSA signature', async () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const signature = await crypto.generateRsaSignature({
      input: {
        privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
        method: 'sha256',
        text: 'FrogBot',
        outputEncoding: 'base64',
      },
      req,
    });

    expect(
      verify('sha256', Buffer.from('FrogBot'), publicKey, Buffer.from(signature, 'base64')),
    ).toBe(true);
  });

  it('encrypts a stored file and persists the armored result', async () => {
    const { publicKey, privateKey } = await generateKey({
      type: 'ecc',
      curve: 'curve25519Legacy',
      userIDs: [{ name: 'FrogBot' }],
    });

    const create = vi.fn(async ({ file }: { file: { data: Buffer } }) => {
      const message = await readMessage({ armoredMessage: file.data.toString() });
      const decrypted = await decrypt({
        message,
        decryptionKeys: await readPrivateKey({ armoredKey: privateKey }),
        format: 'binary',
      });

      expect(Buffer.from(decrypted.data)).toEqual(Buffer.from('controlled input'));

      return { id: 'encrypted-file' };
    });

    const findByID = vi.fn(() =>
      Promise.resolve({
        id: 'source-file',
        url: '/api/files/source-file',
        filename: 'input.txt',
      }),
    );

    const fetch = vi.fn();
    const request = fileRequest(findByID, create);

    vi.stubGlobal('fetch', fetch);

    const result = await crypto.encryptFile({
      input: { file: 'source-file', publicKey },
      req: request,
    });

    expect(result).toEqual({
      id: 'encrypted-file',
      filename: 'input.txt.pgp',
      mimeType: 'application/pgp-encrypted',
      size: create.mock.calls[0]?.[0].file.data.length,
    });
    expect(findByID).toHaveBeenCalledWith({
      collection: 'files',
      id: 'source-file',
      depth: 0,
      req: request,
      overrideAccess: false,
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledWith({
      collection: 'files',
      data: {},
      req: request,
      overrideAccess: false,
      file: expect.objectContaining({
        name: 'input.txt.pgp',
        mimetype: 'application/pgp-encrypted',
      }),
    });
  });

  it('rejects when the stored file is unavailable', async () => {
    const { publicKey } = await generateKey({
      type: 'ecc',
      curve: 'curve25519Legacy',
      userIDs: [{ name: 'FrogBot' }],
    });

    const create = vi.fn();

    await expect(
      crypto.encryptFile({
        input: { file: 'missing-file', publicKey },
        req: fileRequest(
          () => Promise.resolve({ id: 'missing-file', filename: 'missing.txt' }),
          create,
        ),
      }),
    ).rejects.toThrow("File 'file:missing-file' is unavailable.");
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects with the reason when the run stops while it reads the file', async () => {
    const controller = new AbortController();
    const create = vi.fn();
    const findByID = () => {
      controller.abort(new Error('Stopped by the person.'));

      return Promise.resolve({ id: 'source-file', filename: 'input.txt' });
    };

    await expect(
      crypto.encryptFile({
        input: { file: 'source-file', publicKey: 'unused' },
        req: fileRequest(findByID, create, controller.signal),
      }),
    ).rejects.toThrow('Stopped by the person.');
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects without a files collection', async () => {
    await expect(
      crypto.encryptFile({
        input: { file: 'source-file', publicKey: 'invalid' },
        req: {
          url: 'https://app.test/action',
          headers: new Headers(),
          frogbot: { config: { files: undefined } },
        } as never,
      }),
    ).rejects.toThrow('requires a files collection');
  });
});
