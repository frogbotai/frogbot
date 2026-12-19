import { MigrateUpArgs, MigrateDownArgs, sql } from '@frogbotai/db-postgres';

export async function up({ db, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "chats" ADD COLUMN "tool_grants" jsonb;`);
}

export async function down({ db, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "chats" DROP COLUMN "tool_grants";`);
}
