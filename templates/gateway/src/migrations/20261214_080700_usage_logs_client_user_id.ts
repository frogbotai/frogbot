import { MigrateUpArgs, MigrateDownArgs, sql } from '@frogbotai/db-postgres';

export async function up({ db, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "usage_logs" ADD COLUMN "client_user_id" varchar;
  CREATE INDEX "usage_logs_client_user_id_idx" ON "usage_logs" USING btree ("client_user_id");`);
}

export async function down({ db, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP INDEX "usage_logs_client_user_id_idx";
  ALTER TABLE "usage_logs" DROP COLUMN "client_user_id";`);
}
