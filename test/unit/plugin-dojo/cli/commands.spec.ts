import { describe, expect, it } from 'vitest';

import { writeToken } from '../../../../packages/plugins/plugin-dojo/src/cli/auth.js';
import { runDojo } from '../../../../packages/plugins/plugin-dojo/src/cli/commands.js';
import type { FakeDojo } from './fakeDojo.js';
import { startFakeDojo } from './fakeDojo.js';
import { tempDir, testIO } from './helpers.js';

async function setup(env: Record<string, string> = {}) {
  const dojo = await startFakeDojo();
  const cwd = await tempDir();
  const fullEnv = { XDG_CONFIG_HOME: await tempDir(), FROGBOT_DOJO_URL: dojo.url, ...env };

  dojo.level = 'owner';
  dojo.apps.push({ id: 7, name: 'Deals', slug: 'deals', workspace: 1 });

  const run = async (args: string[], options: { isTTY?: boolean; confirm?: boolean } = {}) => {
    const result = testIO({ cwd, env: fullEnv, ...options });

    return { code: await runDojo(args, result.io), ...result };
  };

  return { dojo, cwd, env: fullEnv, run };
}

describe('FROGBOT_DOJO_TOKEN', () => {
  it('beats the stored token', async () => {
    const { dojo, env, run } = await setup({ FROGBOT_DOJO_TOKEN: 'fb_env' });

    dojo.tokens.set('fb_env', 50);
    dojo.tokens.set('fb_stored', 100);
    await writeToken(env, dojo.url, 'fb_stored');

    const result = await run(['apps', 'get', 'deals']);

    expect(result.code).toBe(0);
    expect(dojo.requests.map(({ headers }) => headers.authorization)).toEqual(['Bearer fb_env']);
  });

  it('fails on a 401 without falling back to the stored token or the device flow', async () => {
    const { dojo, env, run } = await setup({ FROGBOT_DOJO_TOKEN: 'fb_revoked' });

    dojo.tokens.set('fb_stored', 100);
    await writeToken(env, dojo.url, 'fb_stored');

    const result = await run(['apps', 'get', 'deals']);

    expect(result.code).toBe(3);
    expect(result.stderr()).toEqual([
      `[frogbot] Dojo didn't accept FROGBOT_DOJO_TOKEN at ${dojo.url}; it may be revoked. Set a working key, or unset it and run frogbot dojo login.`,
    ]);
    expect(dojo.paths()).toEqual(['GET /api/apps/deals/cli']);
  });

  it('makes whoami and login exit with the sign-in code without the device flow', async () => {
    const { dojo, run } = await setup({ FROGBOT_DOJO_TOKEN: 'fb_revoked' });

    expect((await run(['whoami'])).code).toBe(3);
    expect((await run(['login', '--wait'])).code).toBe(3);
    expect(dojo.paths()).not.toContain('POST /api/cli/device/code');
  });

  it('answers whoami --json with NOT_SIGNED_IN when Dojo refuses the token', async () => {
    const { dojo, run } = await setup({ FROGBOT_DOJO_TOKEN: 'fb_revoked' });
    const result = await run(['whoami', '--json']);

    expect(result.code).toBe(3);
    expect(JSON.parse(result.stdout().join('\n'))).toEqual({
      ok: false,
      code: 'NOT_SIGNED_IN',
      error: `Dojo didn't accept FROGBOT_DOJO_TOKEN at ${dojo.url}.`,
      needs: 'sign-in',
    });
  });
});

describe('signing in', () => {
  it('signs in with login --wait and shows the account and workspaces', async () => {
    const { dojo, run } = await setup();
    const result = await run(['login', '--wait']);

    expect(result.code).toBe(0);
    expect(result.stdout().slice(-2)).toEqual([
      `[frogbot] Signed in to ${dojo.url} as colby@example.com.`,
      'trend-capital  Trend Capital',
    ]);
  });

  it('tells whoami to log in instead of signing in itself, with the sign-in exit', async () => {
    const { dojo, run } = await setup();
    const result = await run(['whoami']);

    expect(result.code).toBe(3);
    expect(result.stderr()).toEqual([
      `[frogbot] Not signed in to ${dojo.url}. Run frogbot dojo login.`,
    ]);
    expect(dojo.requests).toEqual([]);
  });

  it('answers whoami --json with NOT_SIGNED_IN and needs sign-in', async () => {
    const { dojo, run } = await setup();
    const result = await run(['whoami', '--json']);

    expect(result.code).toBe(3);
    expect(JSON.parse(result.stdout().join('\n'))).toEqual({
      ok: false,
      code: 'NOT_SIGNED_IN',
      error: `Not signed in to ${dojo.url}. Run frogbot dojo login.`,
      needs: 'sign-in',
    });
    expect(dojo.requests).toEqual([]);
  });

  it('exits 3 with the link under --json without a terminal, and signs in on the run after the person confirms', async () => {
    const { dojo, run } = await setup();
    const link = `${dojo.url}/device?user_code=BCDF-GHJK`;
    const first = await run(['apps', 'list', '--json']);

    expect(first.code).toBe(3);
    expect(JSON.parse(first.stdout().join('\n'))).toEqual({
      ok: false,
      code: 'SIGN_IN_REQUIRED',
      error: expect.stringContaining(link),
      needs: 'sign-in',
      link,
      userCode: 'BCDF-GHJK',
    });
    expect(first.stderr()).toEqual([
      `[frogbot] Sign in to Dojo: open ${link} and confirm the code BCDF-GHJK, then run the command again. Add --wait to wait for the sign-in here, or set FROGBOT_DOJO_TOKEN to a key from "frogbot dojo keys create".`,
    ]);
    expect(dojo.paths()).toEqual(['POST /api/cli/device/code']);

    dojo.pendingPolls = 0;

    const second = await run(['apps', 'list', '--json']);

    expect(second.code).toBe(0);
    expect(dojo.paths()).toEqual([
      'POST /api/cli/device/code',
      'POST /api/cli/device/token',
      'GET /api/apps',
    ]);
  });

  it.each([['pull'], ['logs']])(
    'prints the sign-in error as JSON from apps %s --json',
    async (verb) => {
      const { run } = await setup();
      const result = await run(['apps', verb, 'deals', '--json']);

      expect(result.code).toBe(3);
      expect(JSON.parse(result.stdout().join('\n'))).toMatchObject({
        ok: false,
        needs: 'sign-in',
        userCode: 'BCDF-GHJK',
      });
    },
  );

  it('prints a failed logout as JSON under --json', async () => {
    const { run } = await setup();
    const result = await run(['logout', 'extra', '--json']);

    expect(result.code).toBe(2);
    expect(JSON.parse(result.stdout().join('\n'))).toEqual({
      ok: false,
      code: 'USAGE_ERROR',
      error: 'Usage: frogbot logout [--json] [--wait]',
    });
  });

  it('exits 3 again with the same code while the person has not confirmed it', async () => {
    const { dojo, run } = await setup();

    expect((await run(['login'])).code).toBe(3);
    expect((await run(['login'])).code).toBe(3);
    expect(dojo.paths()).toEqual(['POST /api/cli/device/code', 'POST /api/cli/device/token']);
  });

  it('gets a new code when the kept one expired', async () => {
    const { dojo, run } = await setup();

    dojo.expiredCodes = 1;

    expect((await run(['login'])).code).toBe(3);
    expect((await run(['login'])).code).toBe(3);
    expect(dojo.paths()).toEqual([
      'POST /api/cli/device/code',
      'POST /api/cli/device/token',
      'POST /api/cli/device/code',
    ]);
  });
});

const member = { id: 3, email: 'ada@example.com', role: 'viewer' };
const projectReplies = {
  'GET /api/projects': { docs: [{ id: 'p1', name: 'Deals', workspace: 1 }] },
};

const twoWorkspaces = {
  'GET /api/workspaces': {
    docs: [
      { id: 1, name: 'Trend Capital', slug: 'trend-capital' },
      { id: 2, name: 'Acme', slug: 'acme' },
    ],
  },
};

const handover = {
  id: 'h1',
  kind: 'app',
  name: 'Deals',
  sender: 'Ada',
  fromWorkspace: 'Trend Capital',
  email: 'bo@example.com',
  expiresAt: '2026-11-29T00:00:00Z',
  status: 'pending',
  recipient: true,
  workspaces: [{ id: 2, name: 'Acme' }],
  toWorkspace: null,
  people: [{ email: 'ada@example.com', level: 'owner' }],
  canRemove: false,
};

const liveDomain = { domain: 'crm.acme.com', record: null, status: 'live' };

const destructive: { args: string[]; asked: string; replies?: Record<string, unknown> }[] = [
  {
    args: ['apps', 'delete', 'deals'],
    asked: 'Move deals to Trash? It stops now and is deleted for good in 30 days unless restored.',
  },
  {
    args: ['members', 'remove', 'ada@example.com'],
    asked: 'Remove ada@example.com from the workspace?',
    replies: { 'GET /api/members': { docs: [member] } },
  },
  { args: ['keys', 'revoke', '4'], asked: 'Revoke key 4 and the keys it made?' },
  {
    args: ['projects', 'delete', 'Deals'],
    asked: 'Delete the project Deals (p1) for good?',
    replies: { 'GET /api/projects': { docs: [{ id: 'p1', name: 'Deals', workspace: 1 }] } },
  },
  {
    args: ['workspaces', 'delete', 'trend-capital'],
    asked:
      'Delete Trend Capital (trend-capital) for good? Its projects, members, API keys and plan go with it.',
  },
  {
    args: ['workspaces', 'owner', 'trend-capital', 'ada@example.com'],
    asked:
      'Make ada@example.com the Owner of trend-capital? You become an Admin, and only they can pay for, change the plan of or delete it.',
    replies: { 'GET /api/members': { docs: [member] } },
  },
  {
    args: ['projects', 'move', 'Deals', '--workspace', 'acme'],
    asked:
      'Move the project Deals and its apps to Acme (acme) now? They keep running at the same addresses; Acme pays for them from then on.',
    replies: { ...projectReplies, ...twoWorkspaces },
  },
  {
    args: ['projects', 'handover', 'Deals', '--to', 'bo@example.com'],
    asked:
      'Hand the project Deals and its apps to bo@example.com? Once they accept, their workspace pays for them.',
    replies: projectReplies,
  },
  {
    args: ['apps', 'move', 'deals', '--workspace', 'acme'],
    asked:
      'Move deals to Acme (acme) now? It keeps running at its address; Acme pays for it from then on.',
    replies: twoWorkspaces,
  },
  {
    args: ['apps', 'move', 'deals', '--project', 'Deals'],
    asked: "Move deals into the project Deals? The project's people get access to it.",
    replies: projectReplies,
  },
  {
    args: ['apps', 'handover', 'deals', '--to', 'bo@example.com'],
    asked:
      'Hand deals to bo@example.com? Once they accept, their workspace pays for it; everyone keeps access, Admins from outside it as Editors.',
  },
  {
    args: ['handovers', 'accept', 'h1', '--workspace', 'acme'],
    asked:
      'Accept Deals from Ada into Acme (acme)? You become its Admin, and Acme pays for it from then on.',
    replies: { ...twoWorkspaces, 'GET /api/handovers/h1/details': handover },
  },
  {
    args: ['handovers', 'remove-access', 'h1'],
    asked: 'Remove 1 person outside Acme from Deals? ada@example.com',
    replies: {
      'GET /api/handovers/h1/details': {
        ...handover,
        status: 'accepted',
        toWorkspace: 'Acme',
        canRemove: true,
      },
    },
  },
  {
    args: ['sharing', 'leave', 'deals'],
    asked: "Leave deals? You'll need a new invite to get back.",
  },
  { args: ['env', 'unset', 'deals', 'MODE'], asked: 'Remove MODE from deals?' },
  {
    args: ['git', 'disconnect', 'deals'],
    asked: "Disconnect deals's repo? Pushes stop deploying it; deployments already made stay.",
  },
  {
    args: ['domains', 'clear', 'deals'],
    asked: 'Remove the custom domain of deals? It stops reaching the app.',
  },
  {
    args: ['domains', 'set', 'deals', 'www.acme.com'],
    asked: 'Replace crm.acme.com with www.acme.com on deals?',
    replies: { 'GET /api/apps/7/domain': liveDomain },
  },
];

const changes = (dojo: FakeDojo) => dojo.paths().filter((route) => !route.startsWith('GET '));

describe('destructive verbs', () => {
  it.each(destructive)(
    '$args exits 2 naming --yes without a terminal',
    async ({ args, replies = {} }) => {
      const { dojo, run } = await setup({ FROGBOT_DOJO_TOKEN: 'fb_env' });

      dojo.tokens.set('fb_env', 50);

      for (const [route, body] of Object.entries(replies)) dojo.replies.set(route, { body });

      for (const extra of [[], ['--json']]) {
        const result = await run([...args, ...extra]);

        expect(result.code).toBe(2);
        expect(result.stderr()[0]).toMatch(
          /^\[frogbot\] There's no terminal to confirm in: rerun with --yes\./,
        );
      }

      expect(changes(dojo)).toEqual([]);
    },
  );

  it.each(destructive)(
    '$args asks with a terminal and stops when the answer is no',
    async ({ args, asked, replies = {} }) => {
      const { dojo, run } = await setup({ FROGBOT_DOJO_TOKEN: 'fb_env' });

      dojo.tokens.set('fb_env', 50);

      dojo.replies.set('GET /api/apps', {
        body: { docs: [{ id: 7, slug: 'deals', name: 'Deals' }] },
      });

      for (const [route, body] of Object.entries(replies)) dojo.replies.set(route, { body });

      const result = await run(args, { isTTY: true, confirm: false });

      expect(result.code).toBe(1);
      expect(result.asked).toEqual([asked]);
      expect(result.stderr()).toEqual(['[frogbot] Cancelled.']);
      expect(changes(dojo)).toEqual([]);
    },
  );

  it('sets a first domain without asking', async () => {
    const { dojo, run } = await setup({ FROGBOT_DOJO_TOKEN: 'fb_env' });

    dojo.tokens.set('fb_env', 50);

    dojo.replies.set('GET /api/apps/7/domain', {
      body: { domain: null, record: null, status: null },
    });

    dojo.replies.set('PUT /api/apps/7/domain', { body: liveDomain });

    const result = await run(['domains', 'set', 'deals', 'crm.acme.com']);

    expect(result.code).toBe(0);
    expect(result.asked).toEqual([]);
    expect(changes(dojo)).toEqual(['PUT /api/apps/7/domain']);
  });

  it('names the app it found in the delete question, and trashes that app by id', async () => {
    const { dojo, run } = await setup({ FROGBOT_DOJO_TOKEN: 'fb_env' });

    dojo.tokens.set('fb_env', 50);
    dojo.replies.set('POST /api/apps/7/trash', { body: { deletedAt: 'x', purgeAt: 'y' } });

    const result = await run(['apps', 'delete', '7'], { isTTY: true, confirm: true });

    expect(result.code).toBe(0);
    expect(result.asked).toEqual([
      'Move deals to Trash? It stops now and is deleted for good in 30 days unless restored.',
    ]);
    expect(changes(dojo)).toEqual(['POST /api/apps/7/trash']);
  });
});

describe('secrets', () => {
  it('never prints the sign-in token or a key value, with or without --json', async () => {
    const { dojo, run } = await setup({ FROGBOT_DOJO_TOKEN: 'fb_env' });

    dojo.tokens.set('fb_env', 100);

    dojo.replies.set('PUT /api/apps/7/keys', {
      body: { changed: ['STRIPE_KEY'], retrying: false },
    });

    dojo.replies.set('GET /api/api-keys', {
      body: { docs: [{ id: 100, name: 'CLI', prefix: 'fb_e', canMint: true, createdAt: 'x' }] },
    });

    const commands = [
      ['env', 'set', 'deals', 'STRIPE_KEY=sk_live_supersecret'],
      ['env', 'list', 'deals'],
      ['whoami'],
      ['login'],
      ['logout'],
      ['keys', 'list'],
      ['apps', 'get', 'deals'],
    ];

    for (const args of commands) {
      for (const extra of [[], ['--json']]) {
        const result = await run([...args, ...extra]);
        const printed = [...result.stdout(), ...result.stderr()].join('\n');

        expect(printed, args.join(' ')).not.toContain('fb_env');
        expect(printed, args.join(' ')).not.toContain('sk_live_supersecret');
      }
    }
  });
});

describe('refusals', () => {
  it('names the access a 403 needs', async () => {
    const { dojo, run } = await setup({ FROGBOT_DOJO_TOKEN: 'fb_env' });

    dojo.tokens.set('fb_env', 50);

    dojo.replies.set('PUT /api/apps/7/keys', {
      status: 403,
      body: { errors: [{ message: "Only this app's owners can see or change its keys." }] },
    });

    const result = await run(['env', 'set', 'deals', 'MODE=live']);

    expect(result.code).toBe(1);
    expect(result.stderr()).toEqual([
      "[frogbot] Couldn't change the keys of deals: Only this app's owners can see or change its keys. It needs owner access to the app.",
    ]);
  });

  it('prints the upgrade link on a 402', async () => {
    const { dojo, run } = await setup({ FROGBOT_DOJO_TOKEN: 'fb_env' });

    dojo.tokens.set('fb_env', 50);
    dojo.billing = { paidApps: 0 };

    const result = await run(['apps', 'create', 'CRM', '--json']);
    const upgrade = `${dojo.url}/billing/upgrade?workspace=1&apps=1`;

    expect(result.code).toBe(4);
    expect(JSON.parse(result.stdout().join('\n'))).toEqual({
      ok: false,
      code: 'payment_required',
      error: expect.stringContaining(`Pay for it at ${upgrade}, then run the command again.`),
      needs: 'payment',
      link: upgrade,
    });
    expect(dojo.paths().filter((path) => path === 'GET /api/workspaces/1')).toEqual([]);
  });

  it('names the sign-ins that can mint and exits 1 when Dojo refuses keys create', async () => {
    const { dojo, run } = await setup({ FROGBOT_DOJO_TOKEN: 'fb_env' });

    dojo.tokens.set('fb_env', 50);

    dojo.replies.set('POST /api/api-keys/mint', {
      status: 403,
      body: {
        error:
          "This API key can't mint or rotate API keys. Sign in, or use a key that can mint keys.",
      },
    });

    const result = await run(['keys', 'create', 'ci', '--json']);

    const message =
      "This sign-in can't create keys: This API key can't mint or rotate API keys. Sign in, or use a key that can mint keys. Keys are made by a browser sign-in (frogbot dojo login, without FROGBOT_DOJO_TOKEN) or by a key made with --can-mint.";

    expect(result.code).toBe(1);
    expect(JSON.parse(result.stdout().join('\n'))).toEqual({
      ok: false,
      code: 'FAILED',
      error: message,
      status: 403,
    });
    expect(result.stderr()).toEqual([`[frogbot] ${message}`]);
  });
});

describe('--json', () => {
  it('refuses logs --follow, which never ends in one value', async () => {
    const { dojo, run } = await setup({ FROGBOT_DOJO_TOKEN: 'fb_env' });
    const result = await run(['apps', 'logs', 'deals', '--follow', '--json']);

    expect(result.code).toBe(2);
    expect(result.stderr()[0]).toContain(
      "--follow keeps printing, so it can't end in one JSON value.",
    );
    expect(dojo.requests).toEqual([]);
  });

  it('prints logs as one value', async () => {
    const { dojo, run } = await setup({ FROGBOT_DOJO_TOKEN: 'fb_env' });

    dojo.tokens.set('fb_env', 50);
    dojo.logs.push({ at: '2026-11-07T00:00:00Z', message: 'ready' });

    const result = await run(['apps', 'logs', 'deals', '--json']);

    expect(JSON.parse(result.stdout().join('\n'))).toEqual({
      source: 'runtime',
      lines: [{ at: '2026-11-07T00:00:00Z', message: 'ready' }],
      next: '1',
    });
    expect(result.stderr()).toEqual([]);
  });
});
