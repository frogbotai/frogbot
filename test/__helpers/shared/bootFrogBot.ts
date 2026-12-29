import type { MongooseAdapter } from '@frogbotai/db-mongodb';
import { serve } from '@hono/node-server';
import { createGatewayHandler } from 'frogbot';
import type { FrogBotSanitizedConfig } from 'frogbot/test';
import { FrogBot, getFrogBotPayload } from 'frogbot/test';
import { Hono } from 'hono';
import path from 'path';
import type { Payload } from 'payload';
import { pathToFileURL } from 'url';

import { FrogBotRESTClient } from './FrogBotRESTClient';
import { testDatabaseName } from './testPorts';

export type BootedFrogBot = {
  frogbot: FrogBot;
  payload: Payload;
  restClient: FrogBotRESTClient;
  baseUrl: string;
  shutdown: () => Promise<void>;
};

/**
 * Boot a real frogbot HTTP server configured by `config.ts` in the
 * given test suite directory.
 *
 * The database adapter is determined by the FROGBOT_DATABASE env var
 * and loaded from the generated `test/databaseAdapter.js` file. The
 * Non-file adapters require their corresponding service to be running.
 *
 * Each test file gets its own database to prevent cross-contamination
 * when vitest runs files in parallel. Pass `suiteNameOverride` when
 * multiple spec files share a config directory.
 *
 * Jobs run only when a suite runs them, unless its config sets
 * `jobs.shouldAutoRun`.
 *
 * Returns the `FrogBot` instance, the same surface
 * users see on `req.frogbot`. Payload is not exposed; tests speak
 * frogbot, not Payload.
 *
 * Callers MUST invoke `shutdown` in an `afterAll` hook.
 */
export async function bootFrogBot(
  dirname: string,
  suiteNameOverride?: string,
): Promise<BootedFrogBot> {
  const suiteName = suiteNameOverride ?? path.basename(dirname);
  const dbType = process.env.FROGBOT_DATABASE || 'sqlite';

  if (dbType === 'mongodb') {
    const baseUri =
      process.env.MONGODB_URI || 'mongodb://localhost:27018?directConnection=true&replicaSet=rs0';

    const parsed = new URL(baseUri);
    parsed.pathname = `/${testDatabaseName(`frogbot-test-${suiteName}`)}`;
    process.env.MONGODB_URI = parsed.toString();
  }

  const configPath = path.resolve(dirname, 'config.ts');
  const mod = (await import(pathToFileURL(configPath).href)) as {
    default: FrogBotSanitizedConfig | Promise<FrogBotSanitizedConfig>;
  };

  const config = await mod.default;

  const frogbot: FrogBot = await new FrogBot().init({ config });
  const payload = getFrogBotPayload(frogbot);

  payload.config.jobs.shouldAutoRun ??= () => false;

  if (payload.db.name === 'mongoose') {
    const db = payload.db as MongooseAdapter;
    await Promise.all(Object.values(db.connection.models).map((model) => model.init()));
  }

  const app = createTestServer(frogbot);
  const { port, close: closeServer } = await listen(app);
  const baseUrl = `http://127.0.0.1:${port}`;
  const restClient = new FrogBotRESTClient(baseUrl);

  const shutdown = async () => {
    await closeServer();
    await frogbot.destroy();
  };

  return { frogbot, payload, restClient, baseUrl, shutdown };
}

function createTestServer(frogbot: FrogBot): Hono {
  const app = new Hono();
  app.get('/', (c) => c.json({ ok: true, name: 'frogbot' }));
  if (frogbot.config.ai) {
    const gatewayHandler = createGatewayHandler(frogbot);
    app.all('/api/v1/*', (c) => gatewayHandler(c.req.raw));
  }

  app.all('/api/*', (c) => frogbot.handleRequest(c.req.raw.clone()));

  return app;
}

function listen(app: Hono): Promise<{ port: number; close: () => Promise<void> }> {
  return new Promise((resolve, reject) => {
    const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 }, ({ port }) =>
      resolve({
        port,
        close: () =>
          new Promise<void>((done, fail) => {
            server.close((err) => (err ? fail(err) : done()));
          }),
      }),
    );

    server.once('error', reject);
  });
}
