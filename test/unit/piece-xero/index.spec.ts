import { createHmac } from 'node:crypto';

import type { FrogBotRequest } from 'frogbot/pieces';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

import { oauthScopes } from '../../../packages/frogbot/src/connections/oauth/scopes.js';
import { pieceInstanceRuntime } from '../../../packages/frogbot/src/pieces/definePiece.js';
import type { FrogBotRequest as CoreRequest } from '../../../packages/frogbot/src/types/request.js';
import { xeroActions } from '../../../packages/pieces/piece-xero/src/actions/index.js';
import { createXeroClient } from '../../../packages/pieces/piece-xero/src/client.js';
import { createXero, xeroScopes } from '../../../packages/pieces/piece-xero/src/index.js';
import { xeroTriggers } from '../../../packages/pieces/piece-xero/src/triggers.js';
import { xeroWebhook } from '../../../packages/pieces/piece-xero/src/webhook.js';

type XeroAction = (typeof xeroActions)[number];

type XeroTrigger = (typeof xeroTriggers)[number];

function action<TSlug extends XeroAction['slug']>(slug: TSlug) {
  const definition = xeroActions.find(
    (candidate): candidate is Extract<XeroAction, { slug: TSlug }> => candidate.slug === slug,
  );

  if (!definition) throw new Error(`Missing action ${slug}.`);

  return definition;
}

function trigger<TSlug extends XeroTrigger['slug']>(slug: TSlug) {
  const definition = xeroTriggers.find(
    (candidate): candidate is Extract<XeroTrigger, { slug: TSlug }> => candidate.slug === slug,
  );

  if (!definition) throw new Error(`Missing trigger ${slug}.`);

  return definition;
}

function requestFixture(data: unknown, overrides: object) {
  return { data, headers: new Headers(), signal: null, ...overrides };
}

function request(data: unknown = {}, overrides: object = {}): FrogBotRequest {
  return requestFixture(data, overrides) as unknown as FrogBotRequest;
}

function filesRequest(
  findByID: ReturnType<typeof vi.fn>,
  stored: Record<string, string>,
): FrogBotRequest {
  const frogbot = {
    config: {
      files: { slug: 'files' },
      _internal: {
        payloadConfig: Promise.resolve({
          serverURL: 'https://frog.test',
          collections: [
            {
              slug: 'files',
              upload: {
                handlers: [
                  (_req: unknown, { doc }: { doc: { id: string } }) =>
                    doc.id in stored ? new Response(stored[doc.id]) : undefined,
                ],
              },
            },
          ],
        }),
      },
    },
    findByID,
    createRequest: () => Promise.resolve(req),
  };

  const req = request({}, { url: 'https://frog.test/actions', frogbot });

  return req;
}

function connectedRequest(auth: unknown): FrogBotRequest {
  return request(
    {},
    {
      frogbot: {
        connections: { resolvePieceCredential: vi.fn().mockResolvedValue({ auth, key: auth }) },
      },
      user: null,
    },
  );
}

function coreRequest(): CoreRequest {
  return requestFixture({}, {}) as unknown as CoreRequest;
}

function cursorValue(cursor: unknown, key: string): unknown {
  return cursor && typeof cursor === 'object' ? Reflect.get(cursor, key) : undefined;
}

afterEach(() => vi.unstubAllGlobals());

describe('xero inventory and OAuth', () => {
  it('always requests the identity scopes', () => {
    const xero = createXero({ auth: { accessToken: 'token' } });

    expect(oauthScopes(xero).slice(0, 4)).toEqual(['openid', 'profile', 'email', 'offline_access']);
    expect(oauthScopes(xero)).toContain(xeroScopes.projects);
  });

  it('maps the access token and resolves account identity', async () => {
    const xero = createXero({ auth: { accessToken: 'token' } });
    const oauth = pieceInstanceRuntime(xero).definition.oauth;
    const client = {
      authorize: vi.fn(),
      listTenants: vi.fn(),
      request: vi.fn().mockResolvedValue({
        sub: 'user-1',
        email: 'frog@example.com',
        name: 'Frog',
      }),
    };

    expect(oauth?.toAuth?.({ tokens: { access_token: 'new', refresh_token: 'rotated' } })).toEqual({
      accessToken: 'new',
    });
    await expect(oauth?.account?.({ tokens: {}, client, req: coreRequest() })).resolves.toEqual({
      id: 'user-1',
      label: 'Frog',
      email: 'frog@example.com',
    });
    expect(client.request).toHaveBeenCalledWith(
      { base: 'identity', path: '/identity/connect/userinfo' },
      expect.anything(),
    );
  });

  it('loads every connected tenant as an organization option', async () => {
    const definition = action('createPayment');
    const client = {
      authorize: vi.fn(),
      listTenants: vi.fn().mockResolvedValue([
        { tenantId: 'tenant-1', tenantName: 'One' },
        { tenantId: 'tenant-2', tenantName: 'Two' },
      ]),
      request: vi.fn(),
    };

    await expect(
      definition.options?.tenantId?.({ client, input: {}, options: {}, req: request() }),
    ).resolves.toEqual([
      { label: 'One', value: 'tenant-1' },
      { label: 'Two', value: 'tenant-2' },
    ]);
  });
});

describe('xero transport and actions', () => {
  it('keeps requests under the API base and applies protected headers last', async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ Contacts: [] }), {
        headers: { 'content-type': 'application/json' },
      }),
    );

    vi.stubGlobal('fetch', fetch);
    const client = createXeroClient({ auth: { accessToken: 'secret' } });

    await client.request(
      {
        path: '/Contacts',
        method: 'POST',
        tenantId: 'tenant-1',
        headers: { Authorization: 'leak', 'Xero-Tenant-Id': 'wrong' },
        query: { page: 2, includeArchived: false },
        body: { Contacts: [{ Name: 'Frog' }] },
      },
      action('findContact').output!,
    );

    expect(fetch).toHaveBeenCalledWith(
      new URL('https://api.xero.com/api.xro/2.0/Contacts?page=2&includeArchived=false'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer secret',
          'Content-Type': 'application/json',
          'Xero-Tenant-Id': 'tenant-1',
        }),
        body: JSON.stringify({ Contacts: [{ Name: 'Frog' }] }),
      }),
    );
    await expect(
      client.request({ path: '/../connections' }, action('findContact').output!),
    ).rejects.toThrow('escapes its API base');
  });

  it.each([
    [
      'a validation reply',
      400,
      '{"Message":"A validation exception occurred"}',
      'Xero request failed (400): {"Message":"A validation exception occurred"}',
    ],
    ['an empty reply', 429, '', 'Xero request failed (429)'],
    ['an HTML reply', 503, '<html>Offline</html>', 'Xero request failed (503): <html>Offline'],
  ])('rejects %s with its status and what Xero said', async (_, status, body, message) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status })));

    const client = createXeroClient({ auth: { accessToken: 'secret' } });

    await expect(
      client.request({ path: '/Invoices' }, action('findInvoice').output!),
    ).rejects.toThrow(message);
  });

  it('sends custom calls to the accounting API with the caller tenant header', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ Invoices: [] }));

    vi.stubGlobal('fetch', fetch);

    await expect(
      createXero({ auth: { accessToken: 'secret' } }).customApiCall({
        input: {
          method: 'GET',
          path: '/Invoices',
          query: { page: 2 },
          headers: { 'Xero-Tenant-Id': 'tenant-1' },
        },
        req: connectedRequest({ accessToken: 'secret' }),
      }),
    ).resolves.toEqual({
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: { Invoices: [] },
    });
    expect(String(fetch.mock.calls[0]?.[0])).toBe(
      'https://api.xero.com/api.xro/2.0/Invoices?page=2',
    );

    const headers = new Headers(fetch.mock.calls[0]?.[1]?.headers);

    expect(headers.get('authorization')).toBe('Bearer secret');
    expect(headers.get('xero-tenant-id')).toBe('tenant-1');
    expect(headers.get('accept')).toBe('application/json');
  });

  it.each(['/../connections', '/%2e%2e/connections', '//evil.test/Contacts'])(
    'rejects unsafe custom path %s',
    async (path) => {
      const fetch = vi.fn();

      vi.stubGlobal('fetch', fetch);

      await expect(
        createXero({ auth: { accessToken: 'secret' } }).customApiCall({
          input: { method: 'GET', path, headers: { 'Xero-Tenant-Id': 'tenant-1' } },
          req: connectedRequest({ accessToken: 'secret' }),
        }),
      ).rejects.toThrow('Xero custom API path must be relative to the Xero API.');
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it('replaces all invoice lines without fetching current lines', async () => {
    const client = {
      authorize: vi.fn(),
      listTenants: vi.fn(),
      request: vi.fn().mockResolvedValue({ Invoices: [] }),
    };

    await action('updateInvoice').run({
      input: {
        tenantId: 'tenant-1',
        invoiceId: 'invoice-1',
        replaceAllLineItems: true,
        sentToContact: false,
        lineItems: [{ Description: 'Replacement' }],
      },
      client,
      options: {},
      overrideAccess: false,
      instanceSlug: 'xero',
      req: request(),
    });

    expect(client.request).toHaveBeenCalledTimes(1);
    expect(client.request).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.objectContaining({
          Invoices: [expect.objectContaining({ LineItems: [{ Description: 'Replacement' }] })],
        }),
      }),
      expect.anything(),
    );
  });

  it('merges matching invoice lines and appends new lines', async () => {
    const client = {
      authorize: vi.fn(),
      listTenants: vi.fn(),
      request: vi
        .fn()
        .mockResolvedValueOnce({
          Invoices: [{ LineItems: [{ LineItemID: 'line-1', Description: 'Old', Quantity: 1 }] }],
        })
        .mockResolvedValueOnce({ Invoices: [] }),
    };

    await action('updateInvoice').run({
      input: {
        tenantId: 'tenant-1',
        invoiceId: 'invoice-1',
        replaceAllLineItems: false,
        sentToContact: false,
        lineItems: [{ LineItemID: 'line-1', Description: 'Updated' }, { Description: 'Added' }],
      },
      client,
      options: {},
      overrideAccess: false,
      instanceSlug: 'xero',
      req: request(),
    });

    expect(client.request).toHaveBeenLastCalledWith(
      expect.objectContaining({
        body: expect.objectContaining({
          Invoices: [
            expect.objectContaining({
              LineItems: [
                expect.objectContaining({
                  LineItemID: 'line-1',
                  Description: 'Updated',
                  Quantity: 1,
                }),
                { Description: 'Added' },
              ],
            }),
          ],
        }),
      }),
      expect.anything(),
    );
  });

  it('rejects files storage cannot read before uploading', async () => {
    const client = { authorize: vi.fn(), listTenants: vi.fn(), request: vi.fn() };
    const req = filesRequest(
      vi.fn().mockResolvedValue({
        id: 'file-1',
        url: 'https://evil.test/file.pdf',
        filename: 'missing-xero-file.pdf',
      }),
      {},
    );

    await expect(
      action('uploadAttachment').run({
        input: {
          tenantId: 'tenant-1',
          resourceType: 'Invoices',
          resourceId: 'invoice-1',
          file: 'file-1',
          fileName: 'invoice.pdf',
          contentType: 'application/pdf',
          includeOnline: false,
        },
        client,
        options: {},
        overrideAccess: false,
        instanceSlug: 'xero',
        req,
      }),
    ).rejects.toThrow("File 'file:file-1' is unavailable.");
    expect(client.request).not.toHaveBeenCalled();
  });

  it('reads an authorized file from storage and uploads its bytes', async () => {
    const client = {
      authorize: vi.fn(),
      listTenants: vi.fn(),
      request: vi.fn().mockResolvedValue({ Attachments: [] }),
    };

    const findByID = vi
      .fn()
      .mockResolvedValue({ id: 'file-1', url: '/api/files/file-1', filename: 'invoice.pdf' });

    const req = filesRequest(findByID, { 'file-1': 'pdf' });

    await action('uploadAttachment').run({
      input: {
        tenantId: 'tenant-1',
        resourceType: 'Invoices',
        resourceId: 'invoice-1',
        file: 'file-1',
        fileName: 'invoice.pdf',
        contentType: 'application/pdf',
        includeOnline: true,
      },
      client,
      options: {},
      req,
      overrideAccess: false,
      instanceSlug: 'xero',
    });

    expect(findByID).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'files', id: 'file-1', req, overrideAccess: false }),
    );
    expect(client.request).toHaveBeenCalledWith(
      expect.objectContaining({
        path: '/Invoices/invoice-1/Attachments/invoice.pdf?IncludeOnline=true',
        body: new Uint8Array(Buffer.from('pdf')),
      }),
      expect.anything(),
    );
  });
});

describe('xero webhook', () => {
  it('accepts a signed empty ITR delivery and rejects a bad signature', async () => {
    const body = Buffer.from(JSON.stringify({ events: [] }));
    const signature = createHmac('sha256', 'webhook-key').update(body).digest('base64');
    const req = request(
      {},
      {
        headers: new Headers({ 'x-xero-signature': signature }),
        arrayBuffer: vi.fn().mockResolvedValue(body),
      },
    );

    await expect(
      xeroWebhook.verify!({ req, options: { webhookKey: 'webhook-key' } }),
    ).resolves.toBe(true);
    await expect(
      xeroWebhook.verify!({
        req: { ...req, headers: new Headers({ 'x-xero-signature': 'bad' }) },
        options: { webhookKey: 'webhook-key' },
      }),
    ).resolves.toBe(false);
    expect(xeroWebhook.parse!({ req }).event).toBe('xero.events');
  });

  it('routes one app delivery to matching trigger filters and excludes bills', async () => {
    const delivery = {
      events: [
        {
          eventCategory: 'INVOICE',
          eventType: 'CREATE',
          tenantId: 'tenant-1',
          resourceUrl: 'https://api.xero.com/api.xro/2.0/Invoices/bill',
        },
        {
          eventCategory: 'INVOICE',
          eventType: 'CREATE',
          tenantId: 'tenant-2',
          resourceUrl: 'https://api.xero.com/api.xro/2.0/Invoices/other',
        },
      ],
    };

    const client = {
      authorize: vi.fn(),
      listTenants: vi.fn(),
      request: vi.fn().mockResolvedValue({ Invoices: [{ InvoiceID: 'bill', Type: 'ACCPAY' }] }),
    };

    const definition = trigger('salesInvoiceCreated');

    await expect(
      definition.run({
        input: { tenantId: 'tenant-1', fetchFullRecord: false },
        client,
        options: {},
        req: request(delivery),
      }),
    ).resolves.toHaveLength(1);
    await expect(
      definition.run({
        input: { tenantId: 'tenant-1', fetchFullRecord: true },
        client,
        options: {},
        req: request(delivery),
      }),
    ).resolves.toEqual([]);
  });

  it('requires a tenant ID for every app trigger', () => {
    const appTriggers = xeroTriggers.filter((definition) => definition.type === 'app');

    expect(appTriggers).toHaveLength(4);

    appTriggers.forEach((definition) => {
      expect(definition.input.safeParse({ fetchFullRecord: false }).success).toBe(false);
      expect(
        definition.input.safeParse({ tenantId: 'tenant-1', fetchFullRecord: false }).success,
      ).toBe(true);
    });
  });

  it('isolates multiple subscribers by their required tenant ID', async () => {
    const delivery = {
      events: [
        {
          eventCategory: 'CONTACT',
          eventType: 'CREATE',
          tenantId: 'tenant-1',
          resourceId: 'contact-1',
          resourceUrl: 'https://api.xero.com/api.xro/2.0/Contacts/contact-1',
        },
        {
          eventCategory: 'CONTACT',
          eventType: 'CREATE',
          tenantId: 'tenant-2',
          resourceId: 'contact-2',
          resourceUrl: 'https://api.xero.com/api.xro/2.0/Contacts/contact-2',
        },
      ],
    };

    const definition = trigger('contactCreated');

    const client = { authorize: vi.fn(), listTenants: vi.fn(), request: vi.fn() };
    const tenantOne = await definition.run({
      input: { tenantId: 'tenant-1', fetchFullRecord: false },
      client,
      options: {},
      req: request(delivery),
    });

    const tenantTwo = await definition.run({
      input: { tenantId: 'tenant-2', fetchFullRecord: false },
      client,
      options: {},
      req: request(delivery),
    });

    const mismatch = await definition.run({
      input: { tenantId: 'tenant-3', fetchFullRecord: false },
      client,
      options: {},
      req: request(delivery),
    });

    expect(tenantOne.map(({ data }) => data.resourceId)).toEqual(['contact-1']);
    expect(tenantTwo.map(({ data }) => data.resourceId)).toEqual(['contact-2']);
    expect(mismatch).toEqual([]);
  });
});

describe('xero polling', () => {
  it('seeds capped pages without emitting, then emits only unseen records', async () => {
    const definition = trigger('paymentCreated');

    const client = {
      authorize: vi.fn(),
      listTenants: vi.fn(),
      request: vi.fn().mockImplementation(({ query }) =>
        Promise.resolve({
          Payments: query.page <= 5 ? [{ PaymentID: `payment-${query.page}` }] : [],
        }),
      ),
    };

    const input = { tenantId: 'tenant-1', statuses: [], types: [], pageSize: 1 };
    const first = await definition.run({ input, client, options: {}, req: request() });

    expect(first.events).toEqual([]);
    expect(first.cursor).toMatchObject({ nextPage: 6, modifiedAfter: undefined });

    const second = await definition.run({
      input,
      cursor: first.cursor,
      client,
      options: {},
      req: request(),
    });

    expect(second.events).toEqual([]);
    expect(second.cursor).toMatchObject({ nextPage: 1 });
    expect(cursorValue(second.cursor, 'modifiedAfter')).toBe(
      cursorValue(first.cursor, 'windowStarted'),
    );

    client.request.mockResolvedValue({
      Payments: [{ PaymentID: 'payment-1' }, { PaymentID: 'payment-new' }],
    });

    const third = await definition.run({
      input,
      cursor: second.cursor,
      client,
      options: {},
      req: request(),
    });

    expect(third.events).toEqual([{ PaymentID: 'payment-new' }]);
    expect(client.request).toHaveBeenLastCalledWith(
      expect.objectContaining({
        headers: { 'If-Modified-Since': cursorValue(second.cursor, 'modifiedAfter') },
      }),
      expect.anything(),
    );
  });

  it('writes every poll filter into one where clause', async () => {
    const client = {
      authorize: vi.fn(),
      listTenants: vi.fn(),
      request: vi.fn().mockResolvedValue({ CreditNotes: [] }),
    };

    await trigger('creditNoteCreated').run({
      input: {
        tenantId: 'tenant-1',
        types: ['ACCRECCREDIT', 'ACCPAYCREDIT'],
        statuses: ['PAID'],
        contactId: 'contact-1',
        reference: 'The "big" one',
        dateFrom: '2026-01-02',
        dateTo: '2026-11-30',
        pageSize: 10,
      },
      client,
      options: {},
      req: request(),
    });

    expect(client.request.mock.calls[0]?.[0].query.where).toBe(
      '(Type=="ACCRECCREDIT" OR Type=="ACCPAYCREDIT") AND Status=="PAID" AND ' +
        'Contact.ContactID==guid("contact-1") AND Reference=="The \\"big\\" one" AND ' +
        'Date>=DateTime(2026, 01, 02) AND Date<DateTime(2026, 11, 30)',
    );
  });

  it('tracks reconciliation transitions and applies the ACCPAY bill selector', async () => {
    const reconciled = trigger('paymentReconciled');
    const bills = trigger('billCreated');

    const input = { tenantId: 'tenant-1', statuses: [], types: [], pageSize: 10 };
    const paymentClient = {
      authorize: vi.fn(),
      listTenants: vi.fn(),
      request: vi
        .fn()
        .mockResolvedValueOnce({ Payments: [{ PaymentID: 'payment-1', IsReconciled: false }] })
        .mockResolvedValue({ Payments: [{ PaymentID: 'payment-1', IsReconciled: true }] }),
    };

    const first = await reconciled.run({
      input,
      client: paymentClient,
      options: {},
      req: request(),
    });

    const second = await reconciled.run({
      input,
      cursor: first.cursor,
      client: paymentClient,
      options: {},
      req: request(),
    });

    const third = await reconciled.run({
      input,
      cursor: second.cursor,
      client: paymentClient,
      options: {},
      req: request(),
    });

    expect(first.events).toHaveLength(0);
    expect(second.events).toHaveLength(1);
    expect(third.events).toHaveLength(0);

    const billClient = {
      authorize: vi.fn(),
      listTenants: vi.fn(),
      request: vi.fn().mockResolvedValue({
        Invoices: [
          { InvoiceID: 'sales', Type: 'ACCREC' },
          { InvoiceID: 'bill', Type: 'ACCPAY' },
        ],
      }),
    };

    const result = await bills.run({
      input,
      cursor: { modifiedAfter: '2026-09-13T00:00:00.000Z' },
      client: billClient,
      options: {},
      req: request(),
    });

    expect(result.events).toEqual([{ InvoiceID: 'bill', Type: 'ACCPAY' }]);
    expect(billClient.request).toHaveBeenCalledWith(
      expect.objectContaining({ query: expect.objectContaining({ where: 'Type=="ACCPAY"' }) }),
      expect.anything(),
    );
  });
});
