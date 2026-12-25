import { MigrateUpArgs, MigrateDownArgs, sql } from '@frogbotai/db-postgres';

export async function up({ db, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "frogbot_waitpoints" DROP COLUMN "dispatch_owner";
  ALTER TABLE "frogbot_waitpoints" DROP COLUMN "dispatch_lease_until";`);
}

export async function down({ db, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "frogbot_waitpoints" ADD COLUMN "dispatch_owner" varchar;
  ALTER TABLE "frogbot_waitpoints" ADD COLUMN "dispatch_lease_until" timestamp(3) with time zone;`);
}
