import { createGraphClient, microsoftCloud } from '@frogbotai/piece-microsoft';
import { z } from 'zod';

import { microsoftTeamsAuth } from './config.js';

export type MicrosoftTeamsClient = ReturnType<typeof createMicrosoftTeamsClient>;

export function createMicrosoftTeamsClient({ auth }: { auth: unknown }) {
  const credential = microsoftTeamsAuth.parse(auth);

  const graph = createGraphClient({
    graphUrl: microsoftCloud(credential.cloud).graphUrl,
    accessToken() {
      if (!credential.accessToken) {
        throw new Error('Microsoft Graph actions require a user Graph OAuth connection.');
      }

      return credential.accessToken;
    },
  });

  async function meetingId(type: string, value: string, signal?: AbortSignal) {
    if (type === 'meetingId') return value;

    const escaped = value.replaceAll("'", "''");
    const filter =
      type === 'joinWebUrl'
        ? `JoinWebUrl eq '${escaped}'`
        : `joinMeetingIdSettings/joinMeetingId eq '${escaped}'`;

    const meetings = await graph.page('/me/onlineMeetings', z.object({ id: z.string() }), {
      query: { $filter: filter },
      signal,
    });

    const meeting = meetings.value[0];

    if (!meeting) throw new Error('No meeting found with the provided identifier.');

    return meeting.id;
  }

  return { ...graph, meetingId };
}
