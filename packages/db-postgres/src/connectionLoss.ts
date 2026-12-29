import type { PostgresAdapter } from '@payloadcms/db-postgres';

type PG = PostgresAdapter['pg'];

/**
 * `pg` whose pools log a connection the database closed, such as during a Postgres restart, instead
 * of ending the process with an unhandled `error` event. The pool drops that connection and opens a
 * new one for the next query. A connection that never opened still rejects the call that asked for it.
 */
export function withConnectionLossListener(
  pg: PG,
  logger: { warn: (message: string) => void },
): PG {
  class Pool extends pg.Pool {
    constructor(...args: ConstructorParameters<PG['Pool']>) {
      super(...args);

      this.on('error', () => {});

      this.on('connect', (client) => {
        let lost = false;

        client.on('error', ({ message }) => {
          if (lost) return;

          lost = true;

          logger.warn(
            `[frogbot] Lost a Postgres connection: ${message}. The next query opens a new one.`,
          );
        });
      });
    }
  }

  return Object.create(pg, { Pool: { value: Pool, enumerable: true } }) as PG;
}
