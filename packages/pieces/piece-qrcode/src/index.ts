import { createPieceFile, definePiece, savedPieceFile } from 'frogbot/pieces';
import { toBuffer } from 'qrcode';
import { z } from 'zod';

import { defineAction } from './define.js';

const inputSchema = z.object({
  text: z.string().min(1).meta({ label: 'Content' }),
});

const createQrCodeAction = defineAction({
  slug: 'createQrCode',
  label: { en: 'Create QR code' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'generated a QR code' : `generated ${calls.length} QR codes`,
  description: 'Create a QR code image from text.',
  input: inputSchema,
  output: savedPieceFile,
  idempotent: false,
  async run({ input, req, overrideAccess }) {
    const data = await toBuffer(input.text);

    return createPieceFile(req, 'QR Code', {
      file: { data, name: 'qr-code.png', mimeType: 'image/png' },
      overrideAccess,
    });
  },
});

export const createQrCode = definePiece({
  slug: 'qrcode',
  label: 'QR Code',
  icon: 'qr-code',
  admin: {
    description: 'Create QR code images from text',
    group: 'Core',
  },
  actions: [createQrCodeAction],
});
