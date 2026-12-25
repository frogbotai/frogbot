import { type GoogleCalendar, requestOptions } from '../client.js';

type CalendarOptionsArgs = { client: GoogleCalendar; signal?: AbortSignal };

export const calendars =
  (minAccessRole?: 'writer') =>
  async ({ client, signal }: CalendarOptionsArgs) => {
    const options: Array<{ label: string; value: string }> = [];
    let pageToken: string | undefined;

    do {
      const { data } = await client.calendarList.list(
        { maxResults: 250, minAccessRole, pageToken },
        requestOptions(signal),
      );

      for (const calendar of data.items ?? []) {
        if (calendar.id) {
          options.push({
            label: calendar.summaryOverride ?? calendar.summary ?? calendar.id,
            value: calendar.id,
          });
        }
      }

      pageToken = data.nextPageToken ?? undefined;
    } while (pageToken);

    return options;
  };

export async function colors({ client, signal }: CalendarOptionsArgs) {
  const { data } = await client.colors.get({}, requestOptions(signal));

  return Object.entries(data.event ?? {}).map(([value, color]) => ({
    label: color.background ?? value,
    value,
  }));
}
