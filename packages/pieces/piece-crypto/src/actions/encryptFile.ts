import { createPieceFile, pieceFileId, readPieceFile, savedPieceFile } from 'frogbot/pieces';
import { createMessage, encrypt, readKey } from 'openpgp';
import { z } from 'zod';

import { defineAction } from '../define.js';

const inputSchema = z.object({
  file: pieceFileId.meta({ label: 'File' }),
  publicKey: z.string().meta({ label: 'Public Key' }),
});

export const encryptFile = defineAction({
  slug: 'encryptFile',
  label: 'Encrypt File',
  summary: ({ calls }) =>
    calls.length === 1 ? 'encrypted a file' : `encrypted ${calls.length} files`,
  description: 'Encrypt a file with an ASCII-armored OpenPGP public key.',
  input: inputSchema,
  output: savedPieceFile,
  async run({ input, req, overrideAccess }) {
    const source = await readPieceFile(req, 'Crypto', { id: input.file, overrideAccess });
    const encrypted = await encrypt({
      message: await createMessage({ binary: new Uint8Array(source.data) }),
      encryptionKeys: await readKey({ armoredKey: input.publicKey }),
      format: 'armored',
    });

    return createPieceFile(req, 'Crypto', {
      file: {
        data: Buffer.from(encrypted),
        mimeType: 'application/pgp-encrypted',
        name: `${source.filename}.pgp`,
      },
      overrideAccess,
    });
  },
});
