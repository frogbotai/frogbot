import { MigrateUpArgs, MigrateDownArgs, sql } from '@frogbotai/db-postgres';

export async function up({ db, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "chats" ADD COLUMN "instructions" jsonb;
  ALTER TABLE "messages" ADD COLUMN "text" varchar;
  ALTER TABLE "messages" ADD COLUMN "context" jsonb;`);
}

export async function down({ db, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "chats" DROP COLUMN "instructions";
  ALTER TABLE "messages" DROP COLUMN "text";
  ALTER TABLE "messages" DROP COLUMN "context";`);
}
