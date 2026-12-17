import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  executeAccess,
  Forbidden,
  type FrogBotRequest,
  initTransaction,
  killTransaction,
  ValidationError,
} from 'frogbot';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type BootedFrogBot, bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { canUpdatePage, outsideTransaction, placeOrders, signInLinks } from './app/server.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

let booted: BootedFrogBot;

async function orderCount(): Promise<number> {
  return (await booted.frogbot.count({ collection: 'orders', overrideAccess: true })).totalDocs;
}

beforeAll(async () => {
  booted = await bootFrogBot(dirname, 'public-api-transactions');
});

afterAll(async () => {
  await booted?.shutdown();
});

beforeEach(async () => {
  await clearAndSeed(booted.frogbot, 'empty');
});

describe('initTransaction, commitTransaction, killTransaction', () => {
  it('commit every write when the caller owns the transaction', async () => {
    const req = await booted.frogbot.createRequest();

    await expect(placeOrders(req, [1, 2])).resolves.toBe(true);
    expect(req.transactionID).toBeUndefined();
    expect(await orderCount()).toBe(2);
  });

  it('roll back every write when one fails', async () => {
    const req = await booted.frogbot.createRequest();

    await expect(placeOrders(req, [5, -1])).rejects.toBeInstanceOf(ValidationError);
    expect(req.transactionID).toBeUndefined();
    expect(await orderCount()).toBe(0);
  });

  it('reuse a transaction already on the request, and leave it to its owner', async () => {
    const req = await booted.frogbot.createRequest();

    expect(await initTransaction(req)).toBe(true);

    const outer = await req.transactionID;

    await expect(placeOrders(req, [3, 4])).resolves.toBe(false);
    expect(await req.transactionID).toBe(outer);

    await killTransaction(req);

    expect(await orderCount()).toBe(0);
  });
});

describe('isolateObjectProperty', () => {
  it('gives a request copy whose transaction stays its own', async () => {
    const req = await booted.frogbot.createRequest();
    const outside = outsideTransaction(req);

    outside.transactionID = 'elsewhere';

    expect(req.transactionID).toBeUndefined();
    expect(outside.frogbot).toBe(req.frogbot);
  });

  it('starts in the request’s transaction, so a rollback undoes writes made through the copy', async () => {
    const req = await booted.frogbot.createRequest();

    expect(await initTransaction(req)).toBe(true);

    const outside = outsideTransaction(req);

    await req.frogbot.create({ collection: 'orders', data: { total: 1 }, req: outside });
    await killTransaction(req);

    expect(await orderCount()).toBe(0);
  });
});

describe('executeAccess', () => {
  function requestAs(email: string | null): Promise<FrogBotRequest> {
    return booted.frogbot.createRequest(
      email ? { user: { id: 1, email, collection: 'users' } } : {},
    );
  }

  it('runs the collection’s access function with the request', async () => {
    await expect(canUpdatePage(await requestAs('editor@frogbot.local'), 1)).resolves.toBe(true);
    await expect(canUpdatePage(await requestAs('reader@frogbot.local'), 1)).resolves.toBe(false);
  });

  it('checks a Where result against the doc', async () => {
    const mine = await booted.frogbot.create({
      collection: 'pages',
      data: { title: 'mine' },
      overrideAccess: true,
    });

    const theirs = await booted.frogbot.create({
      collection: 'pages',
      data: { title: 'theirs' },
      overrideAccess: true,
    });

    const author = await requestAs('author@frogbot.local');

    await expect(canUpdatePage(author, mine.id)).resolves.toBe(true);
    await expect(canUpdatePage(author, theirs.id)).resolves.toBe(false);
  });

  it('throws Forbidden when denied, unless errors are disabled', async () => {
    const anonymous = await requestAs(null);

    await expect(executeAccess({ req: anonymous, slug: 'pages' })).rejects.toBeInstanceOf(
      Forbidden,
    );
    await expect(
      executeAccess({ req: anonymous, slug: 'pages', disableErrors: true }),
    ).resolves.toBe(false);
    await expect(
      executeAccess({ req: await requestAs('reader@frogbot.local'), slug: 'pages' }),
    ).resolves.toBe(true);
  });
});

describe('ValidationError', () => {
  it('thrown from a field hook, returns Payload’s 400 with the field', async () => {
    const res = await booted.restClient.post<{ errors: { name: string; data: unknown }[] }>(
      '/api/orders',
      { total: -1 },
    );

    expect(res.status).toBe(400);
    expect(res.body.errors[0]).toMatchObject({
      name: 'ValidationError',
      data: { errors: [{ path: 'total', message: 'A total can’t be negative.' }] },
    });
  });
});

describe('parseCookies and formatAdminURL', () => {
  it('read the session cookie and build admin and API links from the config', async () => {
    const req = await booted.frogbot.createRequest({
      headers: new Headers({ cookie: 'frogbot-token=abc; other=1' }),
    });

    expect(signInLinks(req)).toEqual({
      token: 'abc',
      account: 'https://app.test/account',
      api: 'https://app.test/api/pages',
    });
  });
});
