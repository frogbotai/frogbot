import '../live/env';

import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { createFrogBotSDK } from '@frogbotai/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  FrogBotChatTransport,
  prepareChatRequest,
} from '../../packages/ui/src/chat/rest/transport';
import { createPostgresDatabase } from '../__helpers/shared/db/postgres';
import { describeLive } from '../live/live';
import { getFreePort, spawnServer, terminateProcess, waitForServer } from './process';

const RUN_E2E = process.env.RUN_E2E === '1';
const repoRoot = resolve(import.meta.dirname, '..', '..');
const templates = readdirSync(join(repoRoot, 'templates')).filter((name) =>
  existsSync(join(repoRoot, 'templates', name, 'package.json')),
);

const starterAgents = {
  defaultAgent: 'general',
  agents: [
    expect.objectContaining({
      slug: 'general',
      defaultModel: 'openai/gpt-5.4-mini',
      models: expect.arrayContaining(['openai/gpt-5.4-mini']),
    }),
    expect.objectContaining({
      slug: 'assistant',
      defaultModel: 'openai/gpt-5.4-mini',
      models: ['openai/gpt-5.4-mini'],
    }),
  ],
};

const profiles: Record<string, { title: RegExp; agents: object; liveKeys: string[] }> = {
  agency: {
    title: /<title>[^<]*- FrogBot<\/title>/,
    agents: {
      defaultAgent: 'assistant',
      agents: [
        expect.objectContaining({ slug: 'assistant', defaultModel: 'openai/gpt-5.4-mini' }),
        expect.objectContaining({ slug: 'general', defaultModel: 'openai/gpt-5.4-mini' }),
      ],
    },
    liveKeys: ['OPENAI_API_KEY'],
  },
  gateway: {
    title: /<title>[^<]*- AI Gateway<\/title>/,
    agents: {
      defaultAgent: 'assistant',
      agents: [
        expect.objectContaining({ slug: 'assistant', defaultModel: 'bedrock/us.zai.glm-5.4' }),
      ],
    },
    liveKeys: ['AWS_BEARER_TOKEN_BEDROCK'],
  },
};

const starterProfile = {
  title: /<title>[^<]*- FrogBot<\/title>/,
  agents: starterAgents,
  liveKeys: ['OPENAI_API_KEY'],
};

function isListening(port: number): Promise<boolean> {
  return new Promise((resolveListening) => {
    const socket = connect({ host: '127.0.0.1', port });

    socket.once('connect', () => {
      socket.destroy();
      resolveListening(true);
    });

    socket.once('error', () => resolveListening(false));
  });
}

describe('branding gate', () => {
  it('finds zero Payload references in scaffold + example files', async () => {
    const result = await new Promise<{ code: number; output: string }>((resolveExit) => {
      const child = spawn(process.execPath, [join(repoRoot, 'scripts', 'check-branding.mjs')]);
      let output = '';
      child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
      child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
      child.on('close', (code) => resolveExit({ code: code ?? 1, output }));
    });

    expect(result.output).toContain('zero Payload references');
    expect(result.code).toBe(0);
  });
});

describe.skipIf(!RUN_E2E).each(templates)(
  'scaffold e2e — templates/%s via next dev',
  (template) => {
    const templateDir = join(repoRoot, 'templates', template);
    const profile = profiles[template] ?? starterProfile;
    const { dependencies = {} } = JSON.parse(
      readFileSync(join(templateDir, 'package.json'), 'utf8'),
    ) as { dependencies?: Record<string, string> };

    let postgres: Awaited<ReturnType<typeof createPostgresDatabase>> | undefined;
    let baseURL: string;
    let server: ChildProcess;
    let dataDir: string;
    let token: string;

    beforeAll(async () => {
      const port = await getFreePort();
      baseURL = `http://localhost:${port}`;
      dataDir = mkdtempSync(join(tmpdir(), 'frogbot-e2e-'));
      const require = createRequire(join(templateDir, 'package.json'));
      const nextBin = require.resolve('next/dist/bin/next');

      if ('@frogbotai/db-postgres' in dependencies) {
        postgres = await createPostgresDatabase(`scaffold_${template}`);
      }

      server = spawnServer(
        process.execPath,
        [nextBin, 'dev', '--webpack', '--port', String(port)],
        {
          cwd: templateDir,
          env: {
            ...process.env,
            NODE_ENV: 'development',
            FROGBOT_SECRET: 'e2e-secret',
            DATABASE_URL: postgres?.url.toString() ?? `file:${join(dataDir, 'e2e.db')}`,
            RESEND_API_KEY: '',
          },
        },
      );

      server.stdout?.resume();
      server.stderr?.pipe(process.stderr);

      await waitForServer(server, () => isListening(port), {
        name: 'scaffold dev server',
        timeout: 210000,
        interval: 2000,
      });

      const registration = await fetch(`${baseURL}/api/users/first-register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'scaffold@frogbot.test',
          password: 'frogbot-e2e-password',
          name: 'Scaffold Test',
        }),
      });

      const body = (await registration.json()) as { token: string };
      if (registration.status !== 200) {
        throw new Error(`first-register returned ${registration.status}: ${JSON.stringify(body)}`);
      }

      token = body.token;
    }, 240000);

    afterAll(async () => {
      await terminateProcess(server);
      await postgres?.drop();
      if (dataDir) rmSync(dataDir, { recursive: true, force: true });
    });

    it('serves a FrogBot-branded admin login page', async () => {
      const res = await fetch(`${baseURL}/login`);

      expect(res.status).toBe(200);

      const html = await res.text();

      expect(html).toMatch(profile.title);
      expect(html).toContain('frogbot-graphic-logo');
      expect(html).not.toMatch(/<title>[^<]*Payload[^<]*<\/title>/);
    });

    it('links and serves the home-screen icons without a cookie', async () => {
      const html = await (await fetch(`${baseURL}/login`)).text();

      expect(html).toMatch(
        /<link rel="icon" href="\/api\/frogbot\/app-icon\/32"[^>]*sizes="32x32"/,
      );
      expect(html).toMatch(
        /<link rel="apple-touch-icon" href="\/api\/frogbot\/app-icon\/180"[^>]*sizes="180x180"/,
      );
      expect(html).toContain('<link rel="manifest" href="/api/frogbot/app-manifest"');

      const icon = await fetch(`${baseURL}/api/frogbot/app-icon/180`);
      const bytes = Buffer.from(await icon.arrayBuffer());

      expect(icon.status).toBe(200);
      expect(icon.headers.get('content-type')).toBe('image/png');
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([180, 180]);

      const manifest = await fetch(`${baseURL}/api/frogbot/app-manifest`);

      expect(manifest.headers.get('content-type')).toBe('application/manifest+json');
      expect(await manifest.json()).toMatchObject({ name: 'FrogBot', start_url: '/' });
    });

    it('lists the scaffold agent at /api/agents', async () => {
      const res = await fetch(`${baseURL}/api/agents`, {
        headers: { authorization: `Bearer ${token}` },
      });

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject(profile.agents);
    });

    it('streams SSE from the agent endpoint', async () => {
      const res = await fetch(`${baseURL}/api/agents/assistant`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'text/event-stream',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ prompt: 'Hello!' }),
      });

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/event-stream');

      const reader = res.body!.getReader();
      const { value } = await reader.read();
      await reader.cancel();

      expect(new TextDecoder().decode(value)).toContain('data:');
    });

    describeLive('with a provider key', { keys: profile.liveKeys }, () => {
      it('answers the first chat with the default model', async () => {
        const res = await fetch(`${baseURL}/api/agents/assistant`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'text/event-stream',
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ prompt: 'Reply with exactly the word: ribbit' }),
        });

        expect(res.status).toBe(200);

        const stream = await res.text();

        expect(stream).not.toContain('"type":"error"');
        expect(stream).toContain('"type":"text-delta"');

        const text = [...stream.matchAll(/"type":"text-delta"[^\n]*?"delta":"((?:[^"\\]|\\.)*)"/g)]
          .map((match) => JSON.parse(`"${match[1]}"`) as string)
          .join('');

        expect(text.toLowerCase()).toContain('ribbit');
      }, 120000);

      function expectPersisted(chatId: string | number) {
        const db = new DatabaseSync(join(dataDir, 'e2e.db'));
        const chat = db.prepare('SELECT count(*) AS count FROM chats WHERE id = ?').get(chatId) as {
          count: number;
        };

        const messages = db
          .prepare('SELECT role FROM messages WHERE chat_id = ? ORDER BY role')
          .all(chatId) as Array<{ role: string }>;

        db.close();

        expect(chat.count).toBe(1);
        expect(messages.map(({ role }) => role)).toEqual(['assistant', 'user']);
      }

      it('JSON agent POST returns 200 and persists one complete turn', async () => {
        const response = await fetch(`${baseURL}/api/agents/assistant`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ prompt: 'Reply with exactly: hello' }),
        });

        const body = (await response.json()) as {
          text: string;
          finishReason: string;
          chatId: string | number;
        };

        expect(response.status, JSON.stringify(body)).toBe(200);
        expect(body.text).toBe('hello');
        expect(body.finishReason).toBe('stop');

        expectPersisted(body.chatId);
      });

      it('fully consumed SSE agent POST persists one complete turn', async () => {
        const response = await fetch(`${baseURL}/api/agents/assistant`, {
          method: 'POST',
          headers: {
            accept: 'text/event-stream',
            'content-type': 'application/json',
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ prompt: 'Reply with exactly: hello' }),
        });

        expect(response.status).toBe(200);

        const reader = response.body!.getReader();

        for (;;) {
          if ((await reader.read()).done) break;
        }

        const chatId = response.headers.get('X-FrogBot-Chat-Id');

        expect(chatId).not.toBeNull();

        expectPersisted(chatId!);
      });

      it('sends homepage chat messages through the FrogBot transport', async () => {
        const page = await fetch(baseURL);

        expect(page.status).toBe(200);

        let responseStatus: number | undefined;
        const transport = new FrogBotChatTransport({
          agentSlug: 'assistant',
          sdk: createFrogBotSDK({
            baseURL: `${baseURL}/api`,
            headers: { authorization: `Bearer ${token}` },
            fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
              const response = await fetch(input, init);
              responseStatus = response.status;

              return response;
            },
          }),
          prepareSendMessagesRequest: prepareChatRequest(() => ({})),
        });

        const stream = await transport.sendMessages({
          chatId: 'new:assistant',
          messageId: 'user-1',
          messages: [{ id: 'user-1', role: 'user', parts: [{ type: 'text', text: 'Hello!' }] }],
          trigger: 'submit-message',
          abortSignal: undefined,
        });

        const chunks = [];
        const reader = stream.getReader();

        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
        }

        expect(responseStatus).toBe(200);
        expect(chunks.length).toBeGreaterThan(0);
        expect(
          chunks.some((chunk) => chunk.type === 'text-delta'),
          JSON.stringify(chunks),
        ).toBe(true);
        expect(transport.chatId).toBeDefined();

        expectPersisted(transport.chatId!);
      });
    });

    it('serves the REST API under /api', async () => {
      const res = await fetch(`${baseURL}/api/users/me`);

      expect(res.status).toBe(200);

      const body = (await res.json()) as { user: unknown };

      expect(body.user).toBeNull();
    });

    it('rejects unauthenticated gateway requests with 401', async () => {
      const res = await fetch(`${baseURL}/api/v1/models`);

      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({
        error: {
          message: 'Unauthorized',
          type: 'authentication_error',
          code: 'invalid_api_key',
          param: null,
        },
      });
    });
  },
);
