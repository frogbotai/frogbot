import { auth as google, calendar, type calendar_v3 } from '@googleapis/calendar';

import { googleCalendarAuth } from './config.js';

export type GoogleCalendar = calendar_v3.Calendar;

export function createGoogleCalendarClient({ auth }: { auth: unknown }) {
  const credential = googleCalendarAuth.parse(auth);
  const oauth = new google.OAuth2();
  oauth.setCredentials({ access_token: credential.accessToken });

  return calendar({ version: 'v3', auth: oauth });
}

export async function authorize(client: GoogleCalendar, url: URL, headers: Headers) {
  const auth = client.context._options.auth;
  if (!auth || typeof auth === 'string') {
    throw new Error('[frogbot] Google Calendar client is missing authenticated transport.');
  }

  (await auth.getRequestHeaders(url)).forEach((value, key) => headers.set(key, value));
}

export function requestOptions(signal?: AbortSignal) {
  signal?.throwIfAborted();

  return { signal, retry: false };
}
