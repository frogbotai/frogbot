import { auth as google, drive, type drive_v3 } from '@googleapis/drive';
import { z } from 'zod';

export const googleDriveAuth = z.object({
  accessToken: z.string().min(1).meta({ secret: true }),
});

export type GoogleDriveAuth = z.output<typeof googleDriveAuth>;

export type GoogleDriveClient = drive_v3.Drive;

export function createGoogleDriveClient({ auth }: { auth: unknown }): GoogleDriveClient {
  const credential = googleDriveAuth.parse(auth);
  const oauth = new google.OAuth2();
  oauth.setCredentials({ access_token: credential.accessToken });

  return drive({ version: 'v3', auth: oauth });
}

export async function authorize(client: GoogleDriveClient, url: URL, headers: Headers) {
  const auth = client.context._options.auth;
  if (!auth || typeof auth === 'string') {
    throw new Error('[frogbot] Google Drive client has no authenticated transport.');
  }

  (await auth.getRequestHeaders(url)).forEach((value, key) => headers.set(key, value));
}

export function requestOptions(signal?: AbortSignal) {
  signal?.throwIfAborted();

  return {
    signal,
    timeout: 30_000,
    retry: false,
    maxRedirects: 0,
    redirect: 'error' as const,
  };
}
