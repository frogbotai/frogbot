import { MigrateUpArgs, MigrateDownArgs, sql } from '@frogbotai/db-postgres';

export async function up({ db, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "frogbot_chat_turn_events" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"chat" varchar NOT NULL,
  	"message_id" varchar NOT NULL,
  	"turn_id" varchar NOT NULL,
  	"seq" numeric NOT NULL,
  	"chunks" jsonb NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "messages" ADD COLUMN "client_nonce" varchar;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "frogbot_chat_turn_events_id" integer;
  CREATE INDEX "frogbot_chat_turn_events_chat_idx" ON "frogbot_chat_turn_events" USING btree ("chat");
  CREATE INDEX "frogbot_chat_turn_events_turn_id_idx" ON "frogbot_chat_turn_events" USING btree ("turn_id");
  CREATE INDEX "frogbot_chat_turn_events_updated_at_idx" ON "frogbot_chat_turn_events" USING btree ("updated_at");
  CREATE INDEX "frogbot_chat_turn_events_created_at_idx" ON "frogbot_chat_turn_events" USING btree ("created_at");
  CREATE UNIQUE INDEX "chat_messageId_seq_idx" ON "frogbot_chat_turn_events" USING btree ("chat","message_id","seq");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_frogbot_chat_turn_events_fk" FOREIGN KEY ("frogbot_chat_turn_events_id") REFERENCES "public"."frogbot_chat_turn_events"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "messages_client_nonce_idx" ON "messages" USING btree ("client_nonce");
  CREATE INDEX "payload_locked_documents_rels_frogbot_chat_turn_events_i_idx" ON "payload_locked_documents_rels" USING btree ("frogbot_chat_turn_events_id");`);
}

export async function down({ db, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_frogbot_chat_turn_events_fk";
  ALTER TABLE "frogbot_chat_turn_events" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "frogbot_chat_turn_events" CASCADE;
  
  DROP INDEX "messages_client_nonce_idx";
  DROP INDEX "payload_locked_documents_rels_frogbot_chat_turn_events_i_idx";
  ALTER TABLE "messages" DROP COLUMN "client_nonce";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "frogbot_chat_turn_events_id";`);
}
