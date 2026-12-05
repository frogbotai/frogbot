import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import type { PostgresAdapter } from '@frogbotai/db-postgres';
import type { AgentConfig, FrogBotConfig, FrogBotInstance, Tool } from 'frogbot';
import { FrogBot, resetFrogBotCache } from 'frogbot/test';

import { buildTestConfig } from '../../__helpers/shared/buildTestConfig.js';
import { testPort } from '../../__helpers/shared/testPorts.js';

export const usersSlug = 'users';
export const agentSlug = 'recall';
export const plainAgentSlug = 'plain';
export const chatPort = testPort(3117);

const database = process.env.FROGBOT_DATABASE || 'sqlite';

async function databaseAdapter(name: string, sqlitePath: string): Promise<FrogBotConfig['db']> {
  if (database === 'sqlite') {
    const { sqliteAdapter } = await import('@frogbotai/db-sqlite');

    return sqliteAdapter({ client: { url: `file:${sqlitePath}` } });
  }

  if (database === 'postgres') {
    const { postgresAdapter } = await import('@frogbotai/db-postgres');

    return postgresAdapter({
      pool: {
        connectionString:
          process.env.POSTGRES_URL || 'postgres://frogbot:frogbot@localhost:5433/frogbot',
      },
      schemaName: name,
    });
  }

  throw new Error(`Chat search tests need lexical search, which ${database} lacks here.`);
}

/** Boots FrogBot on one database that outlives each boot, so a later boot can turn `chatSearch` on. */
export function createChatSearchHarness() {
  const name = `chat_search_${randomUUID().replaceAll('-', '')}`;
  const sqlitePath = fileURLToPath(new URL(`./${name}.db`, import.meta.url));
  let frogbot: FrogBotInstance | undefined;
  let booted = false;

  async function boot({
    agents = [],
    chatSearch,
    tools,
  }: {
    chatSearch: AgentConfig['chatSearch'];
    tools?: Tool[];
    agents?: AgentConfig[];
  }): Promise<FrogBotInstance> {
    await frogbot?.destroy();

    const config = await buildTestConfig({
      db: await databaseAdapter(name, sqlitePath),
      admin: { importMap: { autoGenerate: false } },
      collections: [{ slug: usersSlug, auth: true, fields: [] }],
      ai: {
        providers: {
          test: {
            type: 'openai-compatible',
            baseUrl: `http://127.0.0.1:${chatPort}/v1`,
            apiKey: 'test-key',
            models: [{ id: 'gpt-4.1-mini', mode: 'chat' }],
          },
        },
      },
      agents: [
        {
          slug: agentSlug,
          model: 'test/gpt-4.1-mini',
          instructions: 'Help the user.',
          chatSearch,
          ...(tools ? { tools } : {}),
        },
        { slug: plainAgentSlug, model: 'test/gpt-4.1-mini', instructions: 'Plain.' },
        ...agents,
      ],
    });

    (globalThis as { _payload?: Map<string, unknown> })._payload?.delete('default');
    resetFrogBotCache();

    const drop = process.env.PAYLOAD_DROP_DATABASE;

    process.env.PAYLOAD_DROP_DATABASE = booted ? 'false' : 'true';

    try {
      frogbot = await new FrogBot().init({ config });
      booted = true;
    } finally {
      if (drop === undefined) delete process.env.PAYLOAD_DROP_DATABASE;
      else process.env.PAYLOAD_DROP_DATABASE = drop;
    }

    return frogbot;
  }

  async function close(): Promise<void> {
    try {
      if (frogbot && database === 'postgres') {
        await (frogbot.db as unknown as PostgresAdapter).pool.query(
          `DROP SCHEMA "${name}" CASCADE`,
        );
      }
    } finally {
      await frogbot?.destroy();

      (globalThis as { _payload?: Map<string, unknown> })._payload?.delete('default');
      resetFrogBotCache();

      if (database === 'sqlite') {
        await Promise.all(
          ['', '-shm', '-wal'].map((suffix) => rm(`${sqlitePath}${suffix}`, { force: true })),
        );
      }
    }
  }

  async function execute(statement: (table: string) => string): Promise<void> {
    const db = frogbot?.db as unknown as {
      client?: { execute: (sql: string) => Promise<unknown> };
      pool?: { query: (sql: string) => Promise<unknown> };
    };

    const sql = statement(database === 'postgres' ? `"${name}"."messages"` : 'messages');

    await (database === 'postgres' ? db.pool!.query(sql) : db.client!.execute(sql));
  }

  async function clearText(chats: (number | string)[]): Promise<void> {
    const ids = chats.map((id) => `'${String(id)}'`).join(', ');

    await execute((table) => `UPDATE ${table} SET text = NULL WHERE chat_id IN (${ids})`);
  }

  async function insertChats(
    user: number | string,
    count: number,
    lastMessageAt?: string,
  ): Promise<void> {
    const db = frogbot?.db as unknown as {
      drizzle: { insert: (table: unknown) => { values: (rows: unknown[]) => Promise<unknown> } };
      tables: Record<string, unknown>;
    };

    const now = new Date('2026-06-01T10:00:00.000Z').toISOString();

    for (let start = 0; start < count; start += 1000) {
      const rows = Array.from({ length: Math.min(1000, count - start) }, (_, index) => ({
        user,
        title: `Bulk ${start + index}`,
        agent: agentSlug,
        ...(lastMessageAt ? { lastMessageAt } : {}),
        createdAt: now,
        updatedAt: now,
      }));

      await db.drizzle.insert(db.tables.chats).values(rows);
    }
  }

  async function insertMessages(chat: number | string, count: number): Promise<string> {
    const db = frogbot?.db as unknown as {
      drizzle: { insert: (table: unknown) => { values: (rows: unknown[]) => Promise<unknown> } };
      tables: Record<string, unknown>;
    };

    const now = new Date('2026-06-01T10:00:00.000Z').toISOString();
    const width = String(count - 1).length;
    const id = (index: number) => `bulk-${String(chat)}-${String(index).padStart(width, '0')}`;

    for (let start = 0; start < count; start += 500) {
      const rows = Array.from({ length: Math.min(500, count - start) }, (_, offset) => ({
        id: id(start + offset),
        chat,
        role: 'user',
        parts: [{ type: 'text', text: `Bulk note ${start + offset}` }],
        status: 'active',
        createdAt: now,
        updatedAt: now,
      }));

      await db.drizzle.insert(db.tables.messages).values(rows);
    }

    return id(count - 1);
  }

  const pastBindLimit = database === 'postgres' ? 66_000 : 33_000;

  return { boot, clearText, close, insertChats, insertMessages, pastBindLimit };
}
