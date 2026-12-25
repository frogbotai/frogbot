import type { SQLiteAdapter } from '@payloadcms/db-sqlite';

import { createLine, createTurns } from './turns.js';

type Client = SQLiteAdapter['client'];

type Transaction = Awaited<ReturnType<Client['transaction']>>;

type Mode = 'deferred' | 'read' | 'write';

const locked = new WeakSet<Client>();
const commitErrors = new WeakMap<object, Error>();

/**
 * Returns and forgets the error of this transaction's failed commit. Payload's
 * `commitTransaction` swallows commit errors, so the adapter rethrows this one.
 */
export function takeCommitError(transaction: object | undefined): Error | undefined {
  if (!transaction) return undefined;

  const error = commitErrors.get(transaction);

  commitErrors.delete(transaction);

  return error;
}

/**
 * The connection-level pragmas Payload's `connect` sets. libsql opens a fresh connection after
 * each `transaction()`, so they're set again on every one.
 */
export function connectionPragmas({
  busyTimeout,
  wal,
}: Pick<SQLiteAdapter, 'busyTimeout' | 'wal'>): string[] {
  return [
    ...(busyTimeout > 0 ? [`PRAGMA busy_timeout = ${busyTimeout}`] : []),
    ...(wal
      ? [
          `PRAGMA journal_size_limit = ${wal.journalSizeLimit}`,
          `PRAGMA synchronous = ${wal.synchronous}`,
        ]
      : []),
  ];
}

/**
 * Queues the client's writes and transactions, and lets other requests run during a long one. That
 * takes WAL: without it an open transaction can lock readers out, so its statements never pause.
 */
export function installWriteLock({
  client,
  pragmas,
  timeout,
  wal,
}: {
  client: Client;
  pragmas: string[];
  timeout: number;
  wal: boolean;
}): void {
  if (client.protocol !== 'file' || locked.has(client)) return;

  locked.add(client);

  const execute = client.execute.bind(client);
  const transaction = client.transaction.bind(client);
  const lock = createLock(timeout);
  const turns = wal ? createTurns() : undefined;

  const replaceConnection = (mode?: Mode) => {
    const begun = transaction(mode);

    for (const pragma of pragmas) execute(pragma).catch(() => undefined);

    return begun;
  };

  const recover = (error: unknown): never => {
    if (isBusy(error)) {
      replaceConnection('deferred').then(
        (stale) => stale.close(),
        () => undefined,
      );
    }

    throw error;
  };

  const run = <T>(call: () => Promise<T>) => call().catch(recover);
  const batch = client.batch.bind(client);
  const executeMultiple = client.executeMultiple.bind(client);
  const migrate = client.migrate.bind(client);

  client.batch = (...args) => lock.run(() => run(() => batch(...args)));
  client.executeMultiple = (...args) => lock.run(() => run(() => executeMultiple(...args)));
  client.migrate = (...args) => lock.run(() => run(() => migrate(...args)));

  client.execute = (...args) => {
    const call = () => run(() => execute(...args));

    if (!turns) return isRead(args[0]) ? call() : lock.run(call);
    if (isRead(args[0])) return turns.run(call);

    return lock.run(() => {
      if (!isUpdate(args[0])) turns.wrote();

      return call();
    });
  };

  client.transaction = async (mode?: Mode) => {
    const release = await lock.acquire();
    let begun: Transaction;

    try {
      begun = await replaceConnection(mode);
    } catch (error) {
      release();

      return recover(error);
    }

    const { batch, close, execute, executeMultiple, rollback } = begun;
    const line = createLine();

    const inOrder = <T>(statement: () => Promise<T>, last?: boolean) => {
      const call = () => {
        lock.progress();

        return statement();
      };

      return turns ? turns.run(call, line, last) : call();
    };

    begun.execute = (...args) => inOrder(() => execute.apply(begun, args));
    begun.batch = (...args) => inOrder(() => batch.apply(begun, args));
    begun.executeMultiple = (...args) => inOrder(() => executeMultiple.apply(begun, args));

    begun.commit = () =>
      inOrder(async () => {
        try {
          await executeMultiple.call(begun, 'COMMIT');
        } catch (error) {
          commitErrors.set(
            begun,
            error instanceof Error ? error : new Error(String(error), { cause: error }),
          );

          if (!begun.closed) await executeMultiple.call(begun, 'ROLLBACK').catch(() => undefined);

          throw error;
        } finally {
          if (begun.closed) release();
        }
      }, true);

    begun.rollback = () =>
      inOrder(async () => {
        try {
          if (!begun.closed) await rollback.call(begun);
        } finally {
          release();
        }
      }, true);

    begun.close = () => {
      try {
        close.call(begun);
      } finally {
        release();
      }
    };

    return begun;
  };
}

function createLock(timeout: number) {
  const waiting: Array<() => void> = [];
  let held = false;
  let progressed = 0;

  const progress = () => {
    progressed = performance.now();
  };

  const release = () => {
    const next = waiting.shift();

    if (next) next();
    else held = false;
  };

  const acquire = () =>
    new Promise<() => void>((resolve, reject) => {
      const started = performance.now();
      let granted = false;
      let released = false;
      let timer: NodeJS.Timeout | undefined;

      const grant = () => {
        clearTimeout(timer);
        granted = true;
        held = true;
        progress();

        resolve(() => {
          if (released) return;

          released = true;
          release();
        });
      };

      if (!held) return grant();

      const check = () => {
        if (granted) return;

        const now = performance.now();
        const left = Math.max(started, progressed) + timeout - now;

        if (left > 0) return watch(left);

        waiting.splice(waiting.indexOf(grant), 1);

        reject(
          new Error(
            `SQLite write waited ${Math.round(now - started)} ms for the write lock and gave up (\`writeLockTimeout\` is ${timeout} ms without a statement from the writes ahead of it). Either a write ran without \`req\` while a transaction was open, so it waited on the transaction it belongs to (pass \`req\` so it joins the transaction), or a long transaction held the lock while it waited on something else (move that out of the transaction, or raise \`writeLockTimeout\`).`,
          ),
        );
      };

      const watch = (delay: number) => {
        timer = setTimeout(() => setImmediate(check), delay);
      };

      watch(timeout);
      waiting.push(grant);
    });

  return {
    acquire,
    progress,
    async run<T>(fn: () => Promise<T>): Promise<T> {
      const done = await acquire();

      try {
        return await fn();
      } finally {
        done();
      }
    },
  };
}

const readPragmasWithArgument = new Set([
  'foreign_key_check',
  'foreign_key_list',
  'index_info',
  'index_list',
  'index_xinfo',
  'integrity_check',
  'quick_check',
  'table_info',
  'table_list',
  'table_xinfo',
]);

const writePragmas = new Set(['incremental_vacuum', 'optimize', 'wal_checkpoint']);

function maskedSQL(statement: unknown): string | undefined {
  const text =
    typeof statement === 'string' ? statement : (statement as { sql?: unknown } | undefined)?.sql;

  return typeof text === 'string' ? mask(text) : undefined;
}

function isUpdate(statement: unknown): boolean {
  return maskedSQL(statement)?.startsWith('update') ?? false;
}

function isRead(statement: unknown): boolean {
  const sql = maskedSQL(statement);

  if (sql === undefined) return false;

  const pragma = /^pragma\s+(?:\w+\s*\.\s*)?(\w+)\s*(\(|=|;|$)/.exec(sql);

  if (pragma) {
    const [, name, next] = pragma;

    if (next === '(') return readPragmasWithArgument.has(name);

    return next !== '=' && !writePragmas.has(name);
  }

  if (/^explain\b/.test(sql)) return true;

  return /^(?:select|values)\b/.test(sql.startsWith('with') ? mainStatement(sql) : sql);
}

function mask(text: string): string | undefined {
  let out = '';

  for (let index = 0; index < text.length;) {
    const char = text[index];
    const pair = text.slice(index, index + 2);

    if (pair === '--') {
      const end = text.indexOf('\n', index);

      index = end === -1 ? text.length : end + 1;
      out += ' ';
    } else if (pair === '/*') {
      const end = text.indexOf('*/', index + 2);

      if (end === -1) return undefined;

      index = end + 2;
      out += ' ';
    } else if (char === "'" || char === '"' || char === '`' || char === '[') {
      const close = char === '[' ? ']' : char;
      let end = index + 1;

      for (;;) {
        end = text.indexOf(close, end);

        if (end === -1) return undefined;
        if (close !== ']' && text[end + 1] === close) end += 2;
        else break;
      }

      index = end + 1;
      out += char === "'" ? " '' " : ' _ ';
    } else {
      out += char.toLowerCase();
      index += 1;
    }
  }

  return out.trim();
}

function mainStatement(sql: string): string {
  let rest = sql.replace(/^with\s+(?:recursive\s+)?/, '');

  for (;;) {
    const head = /^\w+\s*(?:\([^()]*\)\s*)?as\s+(?:not\s+)?(?:materialized\s+)?\(/.exec(rest);

    if (!head) return '';

    let depth = 1;
    let index = head[0].length;

    for (; index < rest.length && depth > 0; index += 1) {
      if (rest[index] === '(') depth += 1;
      else if (rest[index] === ')') depth -= 1;
    }

    if (depth > 0) return '';

    rest = rest.slice(index).trimStart();

    if (!rest.startsWith(',')) return rest;

    rest = rest.slice(1).trimStart();
  }
}

function isBusy(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    error.code.startsWith('SQLITE_BUSY')
  );
}
