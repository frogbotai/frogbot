import { createHmac } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { FrogBotInstance } from 'frogbot';
import { FROGBOT_QUEUE } from 'frogbot';
import { ensureAutonumbers } from 'frogbot/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { appLink } from '../../templates/agency/src/launch/email.js';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { filesDir, importsDir, mediaDir, ownerCredentials } from '../template-agency/shared.js';
import { launchTestKeys, launchTestServerURL } from './keys.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type Doc = { id: number | string; [key: string]: unknown };

type Call = { body: string; method: string; url: string };

const calls: Call[] = [];

let stripeRefusal: { message: string; only?: 'create' | 'switchOff'; status: number } | undefined;

let links = 0;

const realFetch = globalThis.fetch;

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);

  if (!url.startsWith('https://api.stripe.com/') && !url.startsWith('https://api.resend.com/')) {
    return realFetch(input, init);
  }

  calls.push({ url, method: init?.method ?? 'GET', body: String(init?.body ?? '') });

  if (url.startsWith('https://api.resend.com/')) {
    return Response.json({ id: `email_${calls.length}` });
  }

  const creating = url.endsWith('/v1/payment_links');

  if (
    stripeRefusal &&
    !(stripeRefusal.only === 'switchOff' && creating) &&
    !(stripeRefusal.only === 'create' && !creating)
  ) {
    const { message, status } = stripeRefusal;

    return Response.json({ error: { message } }, { status });
  }

  if (creating) {
    links += 1;

    return Response.json({ id: `plink_${links}`, url: `https://buy.stripe.com/test_${links}` });
  }

  return Response.json({ id: url.split('/').pop(), active: false });
}

const stripeCalls = () => calls.filter(({ url }) => url.startsWith('https://api.stripe.com/'));

const emails = () =>
  calls
    .filter(({ url }) => url.startsWith('https://api.resend.com/'))
    .map(
      ({ body }) =>
        JSON.parse(body) as { html: string; subject: string; text: string; to: string[] | string },
    );

const form = (call: Call) => Object.fromEntries(new URLSearchParams(call.body));

describe('agency template launch kit, with every key set', () => {
  let booted: BootedFrogBot;
  let frogbot: FrogBotInstance;

  beforeAll(async () => {
    vi.stubGlobal('fetch', fakeFetch);
    booted = await bootFrogBot(dirname, 'template-agency-launch');
    frogbot = booted.frogbot;
  });

  afterAll(async () => {
    await booted.shutdown();
    vi.unstubAllGlobals();
    await rm(filesDir, { recursive: true, force: true });
    await rm(importsDir, { recursive: true, force: true });
    await rm(mediaDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await clearAndSeed(frogbot, 'empty');
    await ensureAutonumbers(frogbot);

    await frogbot.delete({
      collection: 'payload-jobs',
      where: { id: { exists: true } },
      overrideAccess: true,
    } as never);

    calls.length = 0;
    links = 0;
    stripeRefusal = undefined;
  });

  afterEach(() => {
    stripeRefusal = undefined;
  });

  async function manager() {
    const user = await frogbot.create({
      collection: 'users',
      data: { ...ownerCredentials, name: 'Maya', roles: ['manager'] },
      overrideAccess: true,
    });

    const { body } = await booted.restClient.post<{ token?: string }>(
      '/api/users/login',
      ownerCredentials,
    );

    return { headers: { Authorization: `JWT ${body.token}` }, id: user.id };
  }

  async function invoice(
    data: Record<string, unknown> = {},
    billingEmail: null | string = 'ap@lumen.example',
  ) {
    const client = await frogbot.create({
      collection: 'clients',
      data: { name: 'Lumen Labs', billingEmail },
      overrideAccess: true,
    });

    return await frogbot.create({
      collection: 'invoices',
      data: {
        client: client.id,
        dueDate: '2027-01-15T12:00:00.000Z',
        lines: [{ description: 'Design sprint', hours: 10, rate: 150 }],
        ...data,
      },
      overrideAccess: true,
      depth: 0,
    });
  }

  const patch = async (
    headers: Record<string, string>,
    id: Doc['id'],
    data: Record<string, unknown>,
  ) =>
    booted.restClient.patch<{ doc?: Doc; errors?: { message: string }[] }>(
      `/api/invoices/${id}`,
      data,
      { headers },
    );

  const saved = async (id: Doc['id']) =>
    await frogbot.findByID({ collection: 'invoices', id, depth: 0, overrideAccess: true });

  const sendQueuedEmail = () => frogbot.jobs.run({ queue: FROGBOT_QUEUE, overrideAccess: true });

  describe('Google sign-in', () => {
    it('sends the sign-in button to Google with the app’s client id and callback', async () => {
      const response = await realFetch(`${booted.baseUrl}/api/users/sign-in/google`, {
        redirect: 'manual',
      });

      expect(response.status).toBe(302);

      const location = new URL(response.headers.get('location') ?? '');

      expect(location.origin + location.pathname).toBe(
        'https://accounts.google.com/o/oauth2/v2/auth',
      );
      expect(location.searchParams.get('client_id')).toBe(launchTestKeys.google.clientId);
      expect(location.searchParams.get('redirect_uri')).toBe(
        `${launchTestServerURL}/api/users/sign-in/google/callback`,
      );
    });
  });

  describe('Stripe pay link', () => {
    it('makes one single-use link for the total when an invoice is sent, and keeps it on later saves', async () => {
      const { headers } = await manager();
      const draft = await invoice();

      expect(stripeCalls()).toHaveLength(0);

      const { status } = await patch(headers, draft.id, { status: 'sent' });

      expect(status).toBe(200);
      expect(stripeCalls()).toHaveLength(1);
      expect(form(stripeCalls()[0])).toMatchObject({
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': 'usd',
        'line_items[0][price_data][unit_amount]': '150000',
        'line_items[0][price_data][product_data][name]': `Invoice ${draft.reference}`,
        'restrictions[completed_sessions][limit]': '1',
        'metadata[invoice]': String(draft.id),
      });
      expect(await saved(draft.id)).toMatchObject({
        payUrl: 'https://buy.stripe.com/test_1',
        stripePaymentLinkId: 'plink_1',
      });

      await patch(headers, draft.id, { notes: 'Thanks!' });

      expect(stripeCalls()).toHaveLength(1);
    });

    it('replaces the link when the total changes, and takes it away when the invoice is void', async () => {
      const { headers } = await manager();
      const draft = await invoice();

      await patch(headers, draft.id, { status: 'sent' });

      await patch(headers, draft.id, {
        lines: [{ description: 'Design sprint', hours: 12, rate: 150 }],
      });

      expect(stripeCalls().map(({ url }) => url.replace('https://api.stripe.com/v1/', ''))).toEqual(
        ['payment_links', 'payment_links', 'payment_links/plink_1'],
      );
      expect(form(stripeCalls()[1])['line_items[0][price_data][unit_amount]']).toBe('180000');
      expect(form(stripeCalls()[2])).toEqual({ active: 'false' });
      expect((await saved(draft.id)).payUrl).toBe('https://buy.stripe.com/test_2');

      await patch(headers, draft.id, { status: 'void' });

      expect(stripeCalls().at(-1)?.url).toBe('https://api.stripe.com/v1/payment_links/plink_2');
      expect(await saved(draft.id)).toMatchObject({
        payUrl: null,
        stripePaymentLinkId: 'plink_2',
      });
    });

    it('refuses a new total while Stripe refuses to switch the old link off', async () => {
      const { headers } = await manager();
      const draft = await invoice();

      await patch(headers, draft.id, { status: 'sent' });

      stripeRefusal = {
        status: 500,
        message: 'Something went wrong on our end',
        only: 'switchOff',
      };

      const { status } = await patch(headers, draft.id, {
        lines: [{ description: 'Design sprint', hours: 20, rate: 150 }],
      });

      expect(status).toBe(502);
      expect(await saved(draft.id)).toMatchObject({
        total: 1500,
        payUrl: 'https://buy.stripe.com/test_1',
        stripePaymentLinkId: 'plink_1',
      });
      expect(stripeCalls().at(-1)?.url).toBe('https://api.stripe.com/v1/payment_links/plink_2');
    });

    it('keeps the old link working when Stripe refuses the new total’s link', async () => {
      const { headers } = await manager();
      const draft = await invoice();

      await patch(headers, draft.id, { status: 'sent' });
      stripeRefusal = { status: 500, message: 'Something went wrong on our end', only: 'create' };

      const { status } = await patch(headers, draft.id, {
        lines: [{ description: 'Design sprint', hours: 12, rate: 150 }],
      });

      expect(status).toBe(502);
      expect(await saved(draft.id)).toMatchObject({
        total: 1500,
        payUrl: 'https://buy.stripe.com/test_1',
        stripePaymentLinkId: 'plink_1',
      });
      expect(stripeCalls().map(({ url }) => url)).not.toContain(
        'https://api.stripe.com/v1/payment_links/plink_1',
      );
    });

    it('duplicates a sent invoice as a draft with no link, and leaves the original’s link working', async () => {
      const { headers } = await manager();
      const draft = await invoice();

      await patch(headers, draft.id, { status: 'sent' });

      const { body, status } = await booted.restClient.post<{ doc?: Doc }>(
        `/api/invoices/${draft.id}/duplicate`,
        {},
        { headers },
      );

      expect(status).toBe(200);
      expect(await saved(body.doc!.id)).toMatchObject({
        status: 'draft',
        payUrl: null,
        stripePaymentLinkId: null,
        paidAt: null,
      });
      expect(await saved(draft.id)).toMatchObject({
        status: 'sent',
        payUrl: 'https://buy.stripe.com/test_1',
        stripePaymentLinkId: 'plink_1',
      });
      expect(stripeCalls()).toHaveLength(1);
    });

    it('refuses to send the invoice when Stripe refuses the link', async () => {
      const { headers } = await manager();
      const draft = await invoice();

      stripeRefusal = { status: 400, message: 'Invalid API Key provided' };

      const { body, status } = await patch(headers, draft.id, { status: 'sent' });

      expect(status).toBe(502);
      expect(body.errors?.[0]?.message).toBe(
        'Stripe refused the pay link: Invalid API Key provided',
      );
      expect(await saved(draft.id)).toMatchObject({ status: 'draft', payUrl: null });
    });

    it('never lets anyone else set the link', async () => {
      const { headers } = await manager();
      const draft = await invoice();

      await patch(headers, draft.id, { payUrl: 'https://evil.example/pay' });

      expect((await saved(draft.id)).payUrl).toBeNull();
    });

    it('still marks an invoice paid or void when Stripe refuses to switch its link off', async () => {
      const { headers } = await manager();
      const draft = await invoice();

      await patch(headers, draft.id, { status: 'sent' });
      stripeRefusal = { status: 401, message: 'Invalid API Key provided' };

      const { status } = await patch(headers, draft.id, { status: 'paid' });

      expect(status).toBe(200);
      expect(await saved(draft.id)).toMatchObject({
        status: 'paid',
        payUrl: null,
        stripePaymentLinkId: 'plink_1',
      });
    });

    it('switches the link off when a sent invoice goes to the trash or is deleted', async () => {
      const { headers } = await manager();
      const trashed = await invoice();
      const deleted = await invoice();

      await patch(headers, trashed.id, { status: 'sent' });
      await patch(headers, deleted.id, { status: 'sent' });
      await patch(headers, trashed.id, { deletedAt: new Date().toISOString() });
      await booted.restClient.delete(`/api/invoices/${deleted.id}`, { headers });

      expect(
        stripeCalls()
          .slice(2)
          .map(({ url, body }) => [url, body]),
      ).toEqual([
        ['https://api.stripe.com/v1/payment_links/plink_1', 'active=false'],
        ['https://api.stripe.com/v1/payment_links/plink_2', 'active=false'],
      ]);
    });
  });

  describe('Stripe webhook', () => {
    const signed = (payload: object, secret = launchTestKeys.stripe.webhookSecret) => {
      const body = JSON.stringify(payload);
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');

      return { body, signature: `t=${timestamp},v1=${signature}` };
    };

    const checkout = (paymentLink: string, paymentStatus = 'paid', invoiceId?: Doc['id']) => ({
      id: 'evt_1',
      object: 'event',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_1',
          object: 'checkout.session',
          payment_link: paymentLink,
          payment_status: paymentStatus,
          metadata: invoiceId === undefined ? {} : { invoice: String(invoiceId) },
        },
      },
    });

    const deliver = ({ body, signature }: { body: string; signature: string }) =>
      realFetch(`${booted.baseUrl}/api/stripe/webhooks`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'stripe-signature': signature },
        body,
      });

    it('marks the invoice paid today when its link is paid, and a replay changes nothing', async () => {
      const { headers } = await manager();
      const draft = await invoice();

      await patch(headers, draft.id, { status: 'sent' });

      const response = await deliver(signed(checkout('plink_1')));

      expect(response.status).toBe(200);
      await expect.poll(async () => (await saved(draft.id)).status).toBe('paid');

      const paid = await saved(draft.id);

      expect(new Date(String(paid.paidAt)).getUTCDate()).toBe(new Date().getDate());
      expect(paid.payUrl).toBeNull();

      const before = stripeCalls().length;

      await deliver(signed(checkout('plink_1')));
      await deliver(signed(checkout('plink_1')));

      expect((await saved(draft.id)).updatedAt).toBe(paid.updatedAt);
      expect(stripeCalls()).toHaveLength(before);
    });

    it('leaves the invoice alone while a payment is still on its way', async () => {
      const { headers } = await manager();
      const draft = await invoice();

      await patch(headers, draft.id, { status: 'sent' });
      await deliver(signed(checkout('plink_1', 'unpaid')));
      await deliver(signed(checkout('plink_unknown')));

      expect((await saved(draft.id)).status).toBe('sent');
    });

    it('marks the invoice paid even when Stripe refuses to switch the paid link off', async () => {
      const { headers } = await manager();
      const draft = await invoice();

      await patch(headers, draft.id, { status: 'sent' });
      stripeRefusal = { status: 404, message: 'No such payment link' };
      await deliver(signed(checkout('plink_1')));

      await expect.poll(async () => (await saved(draft.id)).status).toBe('paid');
    });

    it('records a payment that lands after the invoice went to the trash or void', async () => {
      const { headers } = await manager();
      const trashed = await invoice();
      const voided = await invoice();

      await patch(headers, trashed.id, { status: 'sent' });
      await patch(headers, voided.id, { status: 'sent' });
      stripeRefusal = { status: 500, message: 'Something went wrong on our end' };
      await patch(headers, trashed.id, { deletedAt: new Date().toISOString() });
      await patch(headers, voided.id, { status: 'void' });
      stripeRefusal = undefined;
      await deliver(signed(checkout('plink_1')));
      await deliver(signed(checkout('plink_2')));

      const status = async (id: Doc['id']) =>
        (
          await frogbot.findByID({
            collection: 'invoices',
            id,
            depth: 0,
            overrideAccess: true,
            trash: true,
          })
        ).status;

      await expect.poll(() => status(trashed.id)).toBe('paid');
      await expect.poll(() => status(voided.id)).toBe('paid');
    });

    it('marks the invoice paid when its client pays a link that a total change replaced', async () => {
      const { headers } = await manager();
      const draft = await invoice();

      await patch(headers, draft.id, { status: 'sent' });

      await patch(headers, draft.id, {
        lines: [{ description: 'Design sprint', hours: 12, rate: 150 }],
      });

      expect((await saved(draft.id)).stripePaymentLinkId).toBe('plink_2');

      await deliver(signed(checkout('plink_1', 'paid', draft.id)));

      await expect.poll(async () => (await saved(draft.id)).status).toBe('paid');
    });

    it('answers 400 to an event with a wrong signature', async () => {
      const response = await deliver(signed(checkout('plink_1'), 'whsec_wrong'));

      expect(response.status).toBe(400);
    });
  });

  describe('email', () => {
    it('emails the client’s billing address when an invoice is sent, with the pay link', async () => {
      const { headers } = await manager();
      const draft = await invoice();

      await patch(headers, draft.id, { status: 'sent' });
      await sendQueuedEmail();

      const [mail, ...rest] = emails();

      expect(rest).toHaveLength(0);
      expect(mail).toMatchObject({
        to: 'ap@lumen.example',
        subject: `${draft.reference} from Pondside Studio: $1,500.00`,
      });
      expect(mail?.text).toContain('It is due on January 15, 2027.');
      expect(mail?.text).toContain('Pay $1,500.00: https://buy.stripe.com/test_1');
      expect(mail?.html).toContain('href="https://buy.stripe.com/test_1"');
    });

    it('sends nothing for a client with no billing email, or for an invoice saved again', async () => {
      const { headers } = await manager();
      const draft = await invoice({}, null);

      await patch(headers, draft.id, { status: 'sent' });
      await patch(headers, draft.id, { notes: 'Again' });
      await sendQueuedEmail();

      expect(emails()).toHaveLength(0);
    });

    it('emails each new notification to its person, with a link into the app', async () => {
      const { headers, id: maya } = await manager();
      const theo = await frogbot.create({
        collection: 'users',
        data: {
          email: 'theo@example.com',
          name: 'Theo',
          password: 'frogbot-test',
          roles: ['member'],
        },
        overrideAccess: true,
      });

      const client = await frogbot.create({
        collection: 'clients',
        data: { name: 'Lumen Labs', owner: maya },
        overrideAccess: true,
      });

      const project = await frogbot.create({
        collection: 'projects',
        data: { name: 'Website relaunch', key: 'WEB', client: client.id },
        overrideAccess: true,
      });

      const { body } = await booted.restClient.post<{ doc: Doc }>(
        '/api/tasks',
        { title: 'Write the launch post', project: project.id, assignee: theo.id },
        { headers },
      );

      await sendQueuedEmail();

      expect(emails()).toEqual([
        expect.objectContaining({
          to: 'theo@example.com',
          subject: 'Maya assigned you “Write the launch post”',
          text: expect.stringContaining(
            `Open it: ${launchTestServerURL}/collections/tasks/${body.doc.id}`,
          ),
        }),
      ]);
    });

    it('links to the app’s address, not the Host a request claims', async () => {
      const { headers, id: maya } = await manager();
      const theo = await frogbot.create({
        collection: 'users',
        data: { email: 'theo@example.com', name: 'Theo', password: 'pw-theo-1', roles: ['member'] },
        overrideAccess: true,
      });

      const client = await frogbot.create({
        collection: 'clients',
        data: { name: 'Lumen Labs', owner: maya },
        overrideAccess: true,
      });

      const project = await frogbot.create({
        collection: 'projects',
        data: { name: 'Website relaunch', key: 'WEB', client: client.id },
        overrideAccess: true,
      });

      const base = new URL(booted.baseUrl);
      const payload = JSON.stringify({ title: 'Reset', project: project.id, assignee: theo.id });

      await new Promise<void>((resolve, reject) => {
        const req = httpRequest(
          {
            host: base.hostname,
            port: base.port,
            path: '/api/tasks',
            method: 'POST',
            headers: {
              ...headers,
              host: 'evil.example',
              'content-type': 'application/json',
              'content-length': Buffer.byteLength(payload),
            },
          },
          (res) => {
            res.resume();
            res.on('end', () => resolve());
          },
        );

        req.on('error', reject);
        req.end(payload);
      });

      await sendQueuedEmail();

      const [mail] = emails();

      expect(mail?.to).toBe('theo@example.com');
      expect(mail?.text).toContain(`Open it: ${launchTestServerURL}/collections/tasks/`);
      expect(mail?.text).not.toContain('evil.example');
    });

    it('sends no mail and makes no links while sample records load', async () => {
      const { headers } = await manager();
      const { status } = await booted.restClient.post('/api/seed', undefined, { headers });

      expect(status).toBe(200);

      await sendQueuedEmail();

      expect(calls).toHaveLength(0);
    });
  });
});

describe('agency template email links', () => {
  it('builds a link from the app’s address, and leaves it out when no address is set', () => {
    expect(appLink({ serverURL: 'https://studio.example/', link: '/collections/tasks/3' })).toBe(
      'https://studio.example/collections/tasks/3',
    );
    expect(appLink({ serverURL: undefined, link: '/collections/tasks/3' })).toBeUndefined();
    expect(appLink({ serverURL: '', link: '/collections/tasks/3' })).toBeUndefined();
    expect(appLink({ serverURL: undefined, link: 'https://buy.stripe.com/x' })).toBe(
      'https://buy.stripe.com/x',
    );
  });
});
