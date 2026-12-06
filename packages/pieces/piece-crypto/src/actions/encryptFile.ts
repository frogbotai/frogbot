import type { FrogBotRequest } from 'frogbot';
import { createPieceFile, filesCollectionSlug, pieceFileId, readPieceFile } from 'frogbot/pieces';
import { createMessage, encrypt, readKey } from 'openpgp';
import { z } from 'zod';

import { defineAction } from '../define.js';

const fileId = pieceFileId;
const inputSchema = z.object({
  file: fileId.meta({ label: 'File' }),
  publicKey: z.string().meta({ label: 'Public Key' }),
});

const output = z.discriminatedUnion('success', [
  z.object({ success: z.literal(true), filename: z.string().min(1), file: fileId }),
  z.object({ success: z.literal(false), error: z.string().min(1) }),
]);

async function loadFile(req: FrogBotRequest, id: string | number, overrideAccess: boolean) {
  const file = await readPieceFile(req, 'Crypto', { id, overrideAccess });

  return { data: new Uint8Array(file.data), name: file.filename };
}

export const encryptFile = defineAction({
  slug: 'encryptFile',
  label: 'Encrypt File',
  summary: ({ calls }) =>
    calls.length === 1 ? 'encrypted a file' : `encrypted ${calls.length} files`,
  description: 'Encrypt a file with an ASCII-armored OpenPGP public key.',
  input: inputSchema,
  output,
  async run({ input, req, overrideAccess }) {
    try {
      const source = await loadFile(req, input.file, overrideAccess);
      const publicKey = await readKey({ armoredKey: input.publicKey });
      const encrypted = await encrypt({
        message: await createMessage({ binary: source.data }),
        encryptionKeys: publicKey,
        format: 'armored',
      });

      const filename = `${source.name}.pgp`;
      const data = Buffer.from(encrypted);
      filesCollectionSlug(req, 'Crypto');

      req.signal?.throwIfAborted();

      const doc = await createPieceFile(req, 'Crypto', {
        file: { data, mimetype: 'application/pgp-encrypted', name: filename, size: data.length },
        overrideAccess,
      });

      return { success: true, filename, file: doc.id };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Encryption failed',
      };
    }
  },
});
