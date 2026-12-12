import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { FrogBotInstance } from 'frogbot';
import { ensureAutonumbers } from 'frogbot/test';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { launchKeys } from '../../templates/agency/src/launch/index.js';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { filesDir, importsDir, mediaDir } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

describe('agency template launch kit, with no keys', () => {
  let booted: BootedFrogBot;
  let frogbot: FrogBotInstance;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'template-agency-launch-off');
    frogbot = booted.frogbot;
    await clearAndSeed(frogbot, 'empty');
    await ensureAutonumbers(frogbot);
  });

  afterAll(async () => {
    await booted.shutdown();
    await rm(filesDir, { recursive: true, force: true });
    await rm(importsDir, { recursive: true, force: true });
    await rm(mediaDir, { recursive: true, force: true });
  });

  it('reads a key as missing when it is unset or blank, and needs both Google keys', () => {
    expect(launchKeys({})).toEqual({ google: undefined, email: undefined, stripe: undefined });
    expect(
      launchKeys({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: ' ', STRIPE_SECRET_KEY: '' }),
    ).toEqual({ google: undefined, email: undefined, stripe: undefined });
    expect(launchKeys({ RESEND_API_KEY: 're_1' }).email).toEqual({
      apiKey: 're_1',
      from: { address: 'onboarding@resend.dev', name: 'Pondside Studio' },
    });
  });

  it('has no Google sign-in and no Stripe webhook', async () => {
    const google = await fetch(`${booted.baseUrl}/api/users/sign-in/google`, {
      redirect: 'manual',
    });

    const webhook = await fetch(`${booted.baseUrl}/api/stripe/webhooks`, { method: 'POST' });

    expect(google.status).toBe(404);
    expect(webhook.status).toBe(404);
  });

  it('sends an invoice with no pay link and calls nobody', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    const client = await frogbot.create({
      collection: 'clients',
      data: { name: 'Lumen Labs', billingEmail: 'ap@lumen.example' },
      overrideAccess: true,
    } as never);

    const invoice = await frogbot.create({
      collection: 'invoices',
      data: {
        client: client.id,
        status: 'sent',
        lines: [{ description: 'Design sprint', hours: 10, rate: 150 }],
      },
      overrideAccess: true,
      depth: 0,
    } as never);

    expect(invoice).toMatchObject({ status: 'sent', payUrl: null, stripePaymentLinkId: null });
    expect(spy).not.toHaveBeenCalled();

    spy.mockRestore();
  });
});
