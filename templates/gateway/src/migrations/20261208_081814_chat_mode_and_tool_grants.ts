import { MigrateUpArgs, MigrateDownArgs, sql } from '@frogbotai/db-postgres';

export async function up({ db, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "chats" ADD COLUMN "tool_grants" jsonb;
  ALTER TABLE "messages" ADD COLUMN "mode" varchar;`);
}

export async function down({ db, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "chats" DROP COLUMN "tool_grants";
  ALTER TABLE "messages" DROP COLUMN "mode";`);
}
