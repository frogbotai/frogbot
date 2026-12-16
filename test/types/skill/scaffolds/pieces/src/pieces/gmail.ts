// src/pieces/gmail.ts
import { createGmail } from '@frogbotai/piece-gmail';

export const gmail = createGmail({
  oauth: {
    clientId: process.env.GOOGLE_CLIENT_ID!,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
  },
});
