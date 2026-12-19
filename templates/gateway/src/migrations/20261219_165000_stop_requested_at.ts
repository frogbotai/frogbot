import { MigrateUpArgs, MigrateDownArgs, sql } from '@frogbotai/db-postgres';

export async function up({ db, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "frogbot_chat_turns" ADD COLUMN "stop_requested_at" timestamp(3) with time zone;`);
}

export async function down({ db, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "frogbot_chat_turns" DROP COLUMN "stop_requested_at";`);
}
