import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAirtableClient } from '../../../packages/pieces/piece-airtable/src/client.js';
import { newRecord } from '../../../packages/pieces/piece-airtable/src/triggers/records.js';
import { createFrontClient } from '../../../packages/pieces/piece-front/src/client.js';
import { inboundMessageCreated } from '../../../packages/pieces/piece-front/src/triggers.js';
import { createTwilioClient } from '../../../packages/pieces/piece-twilio/src/client.js';
import {
  callCompleted,
  incomingSms,
  recordingCompleted,
} from '../../../packages/pieces/piece-twilio/src/triggers.js';

const now = Date.parse('2026-03-10T00:02:00.000Z');
const minute = 60_000;
const hour = 60 * minute;

type Row = { id: string; at: number };

let rows: Row[];
let requests: URL[];

const history = Array.from({ length: 3000 }, (_, index) => ({
  id: `old${index}`,
  at: now - 72 * hour - index * hour,
}));

function page(url: URL, param: string, size: number, matching: Row[]) {
  const start = Number(url.searchParams.get(param) ?? 0);
  const next = new URL(url);

  next.searchParams.set(param, String(start + size));

  return {
    rows: matching.slice(start, start + size),
    next: start + size < matching.length ? next : undefined,
  };
}

function airtable(url: URL) {
  const after = /^IS_AFTER\(CREATED_TIME\(\),"(.+)"\)$/.exec(
    url.searchParams.get('filterByFormula') ?? '',
  )?.[1];

  const matching = rows.filter((row) => !after || row.at > Date.parse(after));
  const found = page(url, 'offset', 100, matching);

  return {
    records: found.rows.map(({ id, at }) => ({
      id,
      createdTime: new Date(Math.floor(at / 1000) * 1000).toISOString(),
      fields: {},
    })),
    offset: found.next?.searchParams.get('offset') ?? undefined,
  };
}

function front(url: URL) {
  const after = Number(url.searchParams.get('q[after]') ?? 0) * 1000;
  const matching = rows.filter((row) => row.at > after).sort((a, b) => b.at - a.at);
  const found = page(url, 'page_token', 15, matching);

  return {
    _results: found.rows.map(({ id, at }) => ({ id, type: 'inbound', emitted_at: at / 1000 })),
    _pagination: { next: found.next?.href ?? null },
  };
}

function twilio(url: URL) {
  const resource = /(\w+)\.json$/.exec(url.pathname)![1];
  const filter = { Calls: 'StartTime>', Recordings: 'DateCreated>' }[resource];
  const since = Date.parse((filter && url.searchParams.get(filter)) ?? '1970-01-01');
  const matching = rows.filter((row) => row.at >= since).sort((a, b) => b.at - a.at);
  const found = page(url, 'Page', 1000, matching);

  return {
    [resource.toLowerCase()]: found.rows.map(({ id, at }) => ({
      sid: id,
      date_created: new Date(at).toUTCString(),
      status: 'completed',
      direction: 'inbound',
    })),
    next_page_uri: found.next ? `${found.next.pathname}${found.next.search}` : null,
  };
}

const servers: Record<string, (url: URL) => unknown> = {
  'api.airtable.com': airtable,
  'api2.frontapp.com': front,
  'api.twilio.com': twilio,
};

beforeEach(() => {
  rows = [...history];
  requests = [];
  vi.spyOn(Date, 'now').mockReturnValue(now);

  vi.stubGlobal(
    'fetch',
    vi.fn((input: URL | string) => {
      const url = new URL(input);

      requests.push(url);

      return Promise.resolve(Response.json(servers[url.hostname](url)));
    }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const run = { options: {}, req: {} as never };
const ids = (events: unknown[]) => events.map((event) => (event as Row).id).sort();
const sids = (events: { sid: string }[]) => events.map(({ sid }) => sid).sort();

const airtableClient = createAirtableClient({ auth: { personalAccessToken: 'token' } });
const frontClient = createFrontClient({ auth: { apiToken: 'token' } });
const twilioClient = createTwilioClient({ auth: { username: 'AC1', password: 'token' } });

const pollAirtable = (cursor: unknown) =>
  newRecord.run({
    ...run,
    client: airtableClient,
    input: { baseId: 'app', tableId: 'tbl' },
    cursor: cursor as number,
  });

describe('a poll asks the provider for recent records only', () => {
  it('reads one page of Airtable records', async () => {
    rows.push({ id: 'before', at: now - 5 * minute }, { id: 'after', at: now - 4 * minute });

    const { events } = await pollAirtable(now - 5 * minute);

    expect(ids(events)).toEqual(['after']);
    expect(requests).toHaveLength(1);
  });

  it('emits an Airtable record created in the second of a poll, once', async () => {
    const first = await pollAirtable(now - 5 * minute);

    rows.push({ id: 'same-second', at: now });
    vi.mocked(Date.now).mockReturnValue(now + 2 * minute);

    const second = await pollAirtable(first.cursor);

    vi.mocked(Date.now).mockReturnValue(now + 4 * minute);

    const third = await pollAirtable(second.cursor);

    expect(ids(second.events)).toEqual(['same-second']);
    expect(third.events).toEqual([]);
  });

  it('reads every new Airtable record when they fill several pages', async () => {
    rows.push(...Array.from({ length: 250 }, (_, index) => ({ id: `new${index}`, at: now - 1 })));

    const { events } = await pollAirtable(now - 5 * minute);

    expect(events).toHaveLength(250);
    expect(requests).toHaveLength(3);
  });

  it('reads one page of Front events', async () => {
    rows.push({ id: 'before', at: now - 5 * minute }, { id: 'after', at: now - 5 * minute + 1 });

    const { events } = await inboundMessageCreated.run({
      ...run,
      client: frontClient,
      input: {},
      cursor: now - 5 * minute,
    });

    expect(ids(events)).toEqual(['after']);
    expect(requests).toHaveLength(1);
  });

  it.each([
    ['calls', callCompleted],
    ['recordings', recordingCompleted],
  ])('reads one page of Twilio %s across midnight', async (_name, trigger) => {
    const cursor = { date: now - 5 * minute, sid: 'before' };

    rows.push({ id: 'before', at: cursor.date }, { id: 'late', at: cursor.date + 1000 });
    rows.push({ id: 'after', at: now });

    const { events } = await trigger.run({ ...run, client: twilioClient, input: {}, cursor });

    expect(sids(events)).toEqual(['after', 'late']);
    expect(requests).toHaveLength(1);
  });

  it('leaves Twilio messages unfiltered, because they filter by sent date and not created date', async () => {
    await incomingSms.run({
      ...run,
      client: twilioClient,
      input: { phoneNumber: '+15550001' },
      cursor: { date: now, sid: 'before' },
    });

    expect(requests[0].searchParams.has('DateSent>')).toBe(false);
  });
});
