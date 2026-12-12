import { MigrateUpArgs, MigrateDownArgs, sql } from '@frogbotai/db-postgres';

export async function up({ db, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_chats_kind" AS ENUM('consult');
  ALTER TABLE "chats" ADD COLUMN "parent_chat_id" integer;
  ALTER TABLE "chats" ADD COLUMN "kind" "enum_chats_kind";
  ALTER TABLE "chats" ADD CONSTRAINT "chats_parent_chat_id_chats_id_fk" FOREIGN KEY ("parent_chat_id") REFERENCES "public"."chats"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "chats_parent_chat_idx" ON "chats" USING btree ("parent_chat_id");
  CREATE INDEX "chats_kind_idx" ON "chats" USING btree ("kind");`);
}

export async function down({ db, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "chats" DROP CONSTRAINT "chats_parent_chat_id_chats_id_fk";
  
  DROP INDEX "chats_parent_chat_idx";
  DROP INDEX "chats_kind_idx";
  ALTER TABLE "chats" DROP COLUMN "parent_chat_id";
  ALTER TABLE "chats" DROP COLUMN "kind";
  DROP TYPE "public"."enum_chats_kind";`);
}
