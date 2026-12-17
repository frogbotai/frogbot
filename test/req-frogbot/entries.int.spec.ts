import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPayloadRequest, type PayloadRequest } from 'payload';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type BootedFrogBot, bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearProbeLog, seen } from './probe.js';
import requestFunctions from './rows.json' with { type: 'json' };

type Call = 'args' | 'doc' | 'req' | 'value';

type Row = { call: Call };

const dirname = path.dirname(fileURLToPath(import.meta.url));

let booted: BootedFrogBot;

beforeAll(async () => {
  booted = await bootFrogBot(dirname, 'req-frogbot-entries');
});

afterAll(async () => {
  await booted?.shutdown();
});

beforeEach(() => {
  clearProbeLog();
});

function isProbe(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;

  const { name, path: route, slug } = value as Record<string, unknown>;

  return [name, route, slug].some((id) => typeof id === 'string' && /probe/.test(id));
}

function step(values: unknown[], segment: string): unknown[] {
  const list = segment.endsWith('[]');
  const name = list ? segment.slice(0, -2) : segment;
  const next = values.map((value) => (value as Record<string, unknown> | undefined)?.[name]);

  if (!list) return next;

  return next.flatMap((value) => {
    const items = Array.isArray(value) ? value : [];

    return items.some(isProbe) ? items.filter(isProbe) : items;
  });
}

function probedFields(fields: unknown): unknown[] {
  return (fields as { name?: string }[]).filter((field) => field.name?.startsWith('probed'));
}

function resolve(option: string): unknown[] {
  const { payload } = booted;
  const [scope, ...rest] = option.split('.');
  const fieldAt = rest.indexOf('Field');
  const probes = payload.collections.probes.config;

  if (scope === 'Collection') return rest.reduce(step, [probes]);

  if (scope === 'Field') return rest.reduce(step, probedFields(probes.fields));

  if (fieldAt >= 0) {
    const owners = rest.slice(0, fieldAt - 1).reduce(step, [payload.config]);
    const listName = rest[fieldAt - 1].slice(0, -2);

    return rest.slice(fieldAt + 1).reduce(
      step,
      owners.flatMap((owner) => probedFields((owner as Record<string, unknown>)[listName])),
    );
  }

  return rest.reduce(step, [payload.config]);
}

async function bareRequest(): Promise<PayloadRequest> {
  return createPayloadRequest({ payload: booted.payload });
}

async function invoke(fn: unknown, call: Call): Promise<void> {
  const req = await bareRequest();
  const args = {
    req,
    payload: booted.payload,
    headers: new Headers(),
    args: { req: await bareRequest() },
    collection: booted.payload.collections.probes.config,
    context: {},
    data: {},
    defaultURL: '/doc',
    doc: { id: 1 },
    input: {},
    job: { id: 1, workflowSlug: 'probe-workflow' },
    locales: [],
    operation: 'read',
    originalDoc: {},
    siblingData: {},
    token: 'token',
    user: null,
    value: undefined,
  };

  const target = fn as (...params: unknown[]) => unknown;

  try {
    if (call === 'req') await target(req, {});
    else if (call === 'doc') await target({}, args);
    else if (call === 'value') await target(undefined, args);
    else await target(args);
  } catch (error) {
    if (process.env.DEBUG_REQ_FROGBOT) console.error(error);
  }
}

const rows = Object.entries(requestFunctions.rows as Record<string, Row>);

describe('every function FrogBot calls gets req.frogbot from a bare Payload request', () => {
  it.each(rows)('%s', async (option, row) => {
    const functions = resolve(option).filter((fn) => typeof fn === 'function');

    expect(functions.length).toBeGreaterThan(0);

    for (const fn of functions) await invoke(fn, row.call);

    expect(seen(option).length).toBeGreaterThan(0);
    expect(seen(option).every(Boolean)).toBe(true);
  });
});
