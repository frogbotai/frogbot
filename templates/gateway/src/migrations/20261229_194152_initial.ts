import { MigrateUpArgs, MigrateDownArgs, sql } from '@frogbotai/db-postgres';

export async function up({ db, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_users_models" AS ENUM('anthropic/claude-haiku-5-5', 'anthropic/claude-sonnet-5-5', 'bedrock/openai.gpt-oss-120b-1:0', 'bedrock/qwen.qwen3-32b-v1:0', 'bedrock/us.amazon.nova-lite-v1:0', 'bedrock/us.anthropic.claude-haiku-5-5', 'bedrock/us.anthropic.claude-sonnet-5-5', 'bedrock/us.zai.glm-5.4', 'openai/gpt-5.4-mini', 'openai/gpt-5.5');
  CREATE TYPE "public"."enum_users_roles" AS ENUM('admin', 'user');
  CREATE TYPE "public"."enum_usage_logs_operation" AS ENUM('chat.completions', 'messages', 'responses', 'embeddings', 'images', 'speech', 'transcriptions', 'videos', 'rerank', 'evaluate');
  CREATE TYPE "public"."enum_api_keys_models" AS ENUM('anthropic/claude-haiku-5-5', 'anthropic/claude-sonnet-5-5', 'bedrock/openai.gpt-oss-120b-1:0', 'bedrock/qwen.qwen3-32b-v1:0', 'bedrock/us.amazon.nova-lite-v1:0', 'bedrock/us.anthropic.claude-haiku-5-5', 'bedrock/us.anthropic.claude-sonnet-5-5', 'bedrock/us.zai.glm-5.4', 'openai/gpt-5.4-mini', 'openai/gpt-5.5');
  CREATE TYPE "public"."enum_chats_kind" AS ENUM('consult', 'thread');
  CREATE TYPE "public"."enum_chats_status" AS ENUM('blocked', 'failed', 'working', 'done', 'stopped');
  CREATE TYPE "public"."enum_chats_last_outcome" AS ENUM('completed', 'failed', 'stopped');
  CREATE TYPE "public"."enum_messages_role" AS ENUM('user', 'assistant', 'system');
  CREATE TYPE "public"."enum_messages_status" AS ENUM('active', 'queued');
  CREATE TYPE "public"."enum_messages_delivery" AS ENUM('queue', 'steer');
  CREATE TYPE "public"."enum_frogbot_chat_turns_state" AS ENUM('idle', 'running', 'awaiting');
  CREATE TYPE "public"."enum_frogbot_waitpoints_kind" AS ENUM('delay', 'resumable');
  CREATE TYPE "public"."enum_frogbot_waitpoints_status" AS ENUM('pending', 'resumed', 'expired');
  CREATE TYPE "public"."enum_payload_jobs_log_task_slug" AS ENUM('inline', 'plugin-ai-policy-reset-spend', 'frogbot-sweep-waitpoints', 'frogbot-cleanup-kv');
  CREATE TYPE "public"."enum_payload_jobs_log_state" AS ENUM('failed', 'succeeded');
  CREATE TYPE "public"."enum_payload_jobs_log_parent_task_slug" AS ENUM('inline', 'plugin-ai-policy-reset-spend', 'frogbot-sweep-waitpoints', 'frogbot-cleanup-kv');
  CREATE TYPE "public"."enum_payload_jobs_task_slug" AS ENUM('inline', 'plugin-ai-policy-reset-spend', 'frogbot-sweep-waitpoints', 'frogbot-cleanup-kv');
  CREATE TYPE "public"."enum_payload_llm_instructions_entity_type" AS ENUM('collection', 'global');
  CREATE TABLE "users_models" (
  	"order" integer NOT NULL,
  	"parent_id" integer NOT NULL,
  	"value" "enum_users_models",
  	"id" serial PRIMARY KEY NOT NULL
  );
  
  CREATE TABLE "users_roles" (
  	"order" integer NOT NULL,
  	"parent_id" integer NOT NULL,
  	"value" "enum_users_roles",
  	"id" serial PRIMARY KEY NOT NULL
  );
  
  CREATE TABLE "users_sessions" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_uuid" varchar NOT NULL,
  	"created_at" timestamp(3) with time zone,
  	"expires_at" timestamp(3) with time zone NOT NULL,
  	"refresh_count" numeric,
  	"refreshed_at" timestamp(3) with time zone,
  	"label" varchar,
  	"type" varchar,
  	"metadata" jsonb
  );
  
  CREATE TABLE "users" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"name" varchar,
  	"monthly_budget" numeric,
  	"spend_counter_id" integer,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"email" varchar NOT NULL,
  	"reset_password_token" varchar,
  	"reset_password_expiration" timestamp(3) with time zone,
  	"salt" varchar,
  	"hash" varchar,
  	"reset_password_requested_at" timestamp(3) with time zone,
  	"login_attempts" numeric DEFAULT 0,
  	"lock_until" timestamp(3) with time zone
  );
  
  CREATE TABLE "users_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"users_id" integer
  );
  
  CREATE TABLE "usage_logs" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"api_key_id" integer,
  	"user_id" integer,
  	"chat_id" integer,
  	"request_id" varchar NOT NULL,
  	"run_id" varchar,
  	"model" varchar NOT NULL,
  	"operation" "enum_usage_logs_operation" NOT NULL,
  	"input_tokens" numeric DEFAULT 0 NOT NULL,
  	"output_tokens" numeric DEFAULT 0 NOT NULL,
  	"cached_input_tokens" numeric,
  	"cache_write_tokens" numeric,
  	"reasoning_tokens" numeric,
  	"total_tokens" numeric DEFAULT 0 NOT NULL,
  	"audio_seconds" numeric,
  	"cost_u_s_d" numeric DEFAULT 0 NOT NULL,
  	"finish_reason" varchar,
  	"client_user_id" varchar,
  	"requested_at" timestamp(3) with time zone NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "api_keys_models" (
  	"order" integer NOT NULL,
  	"parent_id" integer NOT NULL,
  	"value" "enum_api_keys_models",
  	"id" serial PRIMARY KEY NOT NULL
  );
  
  CREATE TABLE "api_keys" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"name" varchar NOT NULL,
  	"owner_id" integer NOT NULL,
  	"prefix" varchar NOT NULL,
  	"token_hash" varchar NOT NULL,
  	"last_used_at" timestamp(3) with time zone,
  	"revoked_at" timestamp(3) with time zone,
  	"expires_at" timestamp(3) with time zone,
  	"can_mint" boolean DEFAULT false,
  	"minted_by_id" integer,
  	"monthly_budget" numeric,
  	"spend_counter_id" integer,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "plugin_ai_policy_spend" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"key" varchar NOT NULL,
  	"period" varchar NOT NULL,
  	"amount" numeric DEFAULT 0 NOT NULL,
  	"user_id" integer,
  	"api_key_id" integer,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "chats" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"title" varchar,
  	"user_id" integer,
  	"agent" varchar,
  	"parent_chat_id" integer,
  	"kind" "enum_chats_kind",
  	"status" "enum_chats_status",
  	"last_outcome" "enum_chats_last_outcome",
  	"channel" varchar,
  	"external_id" varchar,
  	"channel_key" varchar,
  	"channel_thread" jsonb,
  	"last_message_at" timestamp(3) with time zone,
  	"auto_approve" boolean DEFAULT false,
  	"instructions" jsonb,
  	"todos" jsonb,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"deleted_at" timestamp(3) with time zone
  );
  
  CREATE TABLE "messages" (
  	"id" varchar PRIMARY KEY NOT NULL,
  	"chat_id" integer NOT NULL,
  	"role" "enum_messages_role" NOT NULL,
  	"parts" jsonb NOT NULL,
  	"metadata" jsonb,
  	"text" varchar,
  	"status" "enum_messages_status" DEFAULT 'active',
  	"delivery" "enum_messages_delivery",
  	"client_nonce" varchar,
  	"model" varchar,
  	"reasoning" varchar,
  	"author" jsonb,
  	"settlements" jsonb,
  	"context" jsonb,
  	"version" numeric DEFAULT 0,
  	"usage_input_tokens" numeric,
  	"usage_output_tokens" numeric,
  	"usage_total_tokens" numeric,
  	"usage_reasoning_tokens" numeric,
  	"usage_cached_input_tokens" numeric,
  	"usage_last_step_input_tokens" numeric,
  	"usage_model" varchar,
  	"usage_provider" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"deleted_at" timestamp(3) with time zone
  );
  
  CREATE TABLE "frogbot_chat_assets" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"owner_id" integer,
  	"chat_id" integer,
  	"sha256" varchar,
  	"text" varchar,
  	"prefix" varchar DEFAULT 'chat-assets',
  	"_objectkey" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"url" varchar,
  	"thumbnail_u_r_l" varchar,
  	"filename" varchar,
  	"mime_type" varchar,
  	"filesize" numeric,
  	"width" numeric,
  	"height" numeric,
  	"_stored" boolean,
  	"_transforms" jsonb,
  	"original_filename" varchar,
  	"original_url" varchar,
  	"original_mime_type" varchar,
  	"original_filesize" numeric,
  	"original_width" numeric,
  	"original_height" numeric,
  	"original_prefix" varchar,
  	"original__objectkey" varchar,
  	"original__stored" boolean,
  	"focal_x" numeric,
  	"focal_y" numeric
  );
  
  CREATE TABLE "frogbot_chat_turns" (
  	"id" varchar PRIMARY KEY NOT NULL,
  	"state" "enum_frogbot_chat_turns_state" DEFAULT 'idle' NOT NULL,
  	"attempt" varchar,
  	"lease_until" timestamp(3) with time zone,
  	"stop_requested_at" timestamp(3) with time zone,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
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
  
  CREATE TABLE "frogbot_waitpoints" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"job_id" varchar NOT NULL,
  	"holder_id" integer,
  	"name" varchar NOT NULL,
  	"token" varchar NOT NULL,
  	"kind" "enum_frogbot_waitpoints_kind" NOT NULL,
  	"ready" boolean DEFAULT false NOT NULL,
  	"status" "enum_frogbot_waitpoints_status" DEFAULT 'pending' NOT NULL,
  	"expires_at" timestamp(3) with time zone,
  	"until" timestamp(3) with time zone,
  	"data" jsonb,
  	"dispatched" boolean DEFAULT false NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "payload_kv" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"key" varchar NOT NULL,
  	"data" jsonb NOT NULL,
  	"expires_at" timestamp(3) with time zone
  );
  
  CREATE TABLE "payload_jobs_log" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"executed_at" timestamp(3) with time zone NOT NULL,
  	"completed_at" timestamp(3) with time zone NOT NULL,
  	"task_slug" "enum_payload_jobs_log_task_slug" NOT NULL,
  	"task_i_d" varchar NOT NULL,
  	"input" jsonb NOT NULL,
  	"output" jsonb,
  	"state" "enum_payload_jobs_log_state" NOT NULL,
  	"error" jsonb,
  	"parent_task_slug" "enum_payload_jobs_log_parent_task_slug",
  	"parent_task_i_d" varchar,
  	"_uuid" varchar
  );
  
  CREATE TABLE "payload_jobs" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"input" jsonb,
  	"meta" jsonb,
  	"completed_at" timestamp(3) with time zone,
  	"total_tried" numeric DEFAULT 0,
  	"has_error" boolean DEFAULT false,
  	"error" jsonb,
  	"task_slug" "enum_payload_jobs_task_slug",
  	"queue" varchar DEFAULT 'default',
  	"wait_until" timestamp(3) with time zone,
  	"processing_until" timestamp(3) with time zone,
  	"processing_token" varchar,
  	"concurrency_key" varchar,
  	"job_id" varchar,
  	"waitpoint" jsonb,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "payload_locked_documents" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"global_slug" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "payload_locked_documents_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"users_id" integer,
  	"usage_logs_id" integer,
  	"api_keys_id" integer,
  	"plugin_ai_policy_spend_id" integer,
  	"chats_id" integer,
  	"messages_id" varchar,
  	"frogbot_chat_assets_id" integer,
  	"frogbot_chat_turns_id" varchar,
  	"frogbot_chat_turn_events_id" integer,
  	"frogbot_waitpoints_id" integer
  );
  
  CREATE TABLE "payload_preferences" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"key" varchar,
  	"value" jsonb,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "payload_preferences_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"users_id" integer
  );
  
  CREATE TABLE "payload_migrations" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"name" varchar,
  	"batch" numeric,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "payload_llm_instructions" (
  	"id" varchar PRIMARY KEY NOT NULL,
  	"entity_slug" varchar NOT NULL,
  	"entity_type" "enum_payload_llm_instructions_entity_type" NOT NULL,
  	"additional_instructions" jsonb,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "payload_llm_instructions_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" varchar NOT NULL,
  	"path" varchar NOT NULL,
  	"users_id" integer
  );
  
  CREATE TABLE "payload_jobs_stats" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"stats" jsonb,
  	"updated_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone
  );
  
  ALTER TABLE "users_models" ADD CONSTRAINT "users_models_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "users_roles" ADD CONSTRAINT "users_roles_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "users_sessions" ADD CONSTRAINT "users_sessions_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "users" ADD CONSTRAINT "users_spend_counter_id_plugin_ai_policy_spend_id_fk" FOREIGN KEY ("spend_counter_id") REFERENCES "public"."plugin_ai_policy_spend"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "users_rels" ADD CONSTRAINT "users_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "users_rels" ADD CONSTRAINT "users_rels_users_fk" FOREIGN KEY ("users_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "usage_logs" ADD CONSTRAINT "usage_logs_api_key_id_api_keys_id_fk" FOREIGN KEY ("api_key_id") REFERENCES "public"."api_keys"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "usage_logs" ADD CONSTRAINT "usage_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "usage_logs" ADD CONSTRAINT "usage_logs_chat_id_chats_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chats"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "api_keys_models" ADD CONSTRAINT "api_keys_models_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."api_keys"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_minted_by_id_api_keys_id_fk" FOREIGN KEY ("minted_by_id") REFERENCES "public"."api_keys"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_spend_counter_id_plugin_ai_policy_spend_id_fk" FOREIGN KEY ("spend_counter_id") REFERENCES "public"."plugin_ai_policy_spend"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "plugin_ai_policy_spend" ADD CONSTRAINT "plugin_ai_policy_spend_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "plugin_ai_policy_spend" ADD CONSTRAINT "plugin_ai_policy_spend_api_key_id_api_keys_id_fk" FOREIGN KEY ("api_key_id") REFERENCES "public"."api_keys"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "chats" ADD CONSTRAINT "chats_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "chats" ADD CONSTRAINT "chats_parent_chat_id_chats_id_fk" FOREIGN KEY ("parent_chat_id") REFERENCES "public"."chats"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "messages" ADD CONSTRAINT "messages_chat_id_chats_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chats"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "frogbot_chat_assets" ADD CONSTRAINT "frogbot_chat_assets_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "frogbot_chat_assets" ADD CONSTRAINT "frogbot_chat_assets_chat_id_chats_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chats"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "frogbot_waitpoints" ADD CONSTRAINT "frogbot_waitpoints_holder_id_payload_jobs_id_fk" FOREIGN KEY ("holder_id") REFERENCES "public"."payload_jobs"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payload_jobs_log" ADD CONSTRAINT "payload_jobs_log_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."payload_jobs"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."payload_locked_documents"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_users_fk" FOREIGN KEY ("users_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_usage_logs_fk" FOREIGN KEY ("usage_logs_id") REFERENCES "public"."usage_logs"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_api_keys_fk" FOREIGN KEY ("api_keys_id") REFERENCES "public"."api_keys"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_plugin_ai_policy_spend_fk" FOREIGN KEY ("plugin_ai_policy_spend_id") REFERENCES "public"."plugin_ai_policy_spend"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_chats_fk" FOREIGN KEY ("chats_id") REFERENCES "public"."chats"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_messages_fk" FOREIGN KEY ("messages_id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_frogbot_chat_assets_fk" FOREIGN KEY ("frogbot_chat_assets_id") REFERENCES "public"."frogbot_chat_assets"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_frogbot_chat_turns_fk" FOREIGN KEY ("frogbot_chat_turns_id") REFERENCES "public"."frogbot_chat_turns"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_frogbot_chat_turn_events_fk" FOREIGN KEY ("frogbot_chat_turn_events_id") REFERENCES "public"."frogbot_chat_turn_events"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_frogbot_waitpoints_fk" FOREIGN KEY ("frogbot_waitpoints_id") REFERENCES "public"."frogbot_waitpoints"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_preferences_rels" ADD CONSTRAINT "payload_preferences_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."payload_preferences"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_preferences_rels" ADD CONSTRAINT "payload_preferences_rels_users_fk" FOREIGN KEY ("users_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_llm_instructions_rels" ADD CONSTRAINT "payload_llm_instructions_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."payload_llm_instructions"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_llm_instructions_rels" ADD CONSTRAINT "payload_llm_instructions_rels_users_fk" FOREIGN KEY ("users_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "users_models_order_idx" ON "users_models" USING btree ("order");
  CREATE INDEX "users_models_parent_idx" ON "users_models" USING btree ("parent_id");
  CREATE INDEX "users_roles_order_idx" ON "users_roles" USING btree ("order");
  CREATE INDEX "users_roles_parent_idx" ON "users_roles" USING btree ("parent_id");
  CREATE INDEX "users_sessions_order_idx" ON "users_sessions" USING btree ("_order");
  CREATE INDEX "users_sessions_parent_id_idx" ON "users_sessions" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "users_sessions_parent_uuid_idx" ON "users_sessions" USING btree ("_parent_id","_uuid");
  CREATE INDEX "users_spend_counter_idx" ON "users" USING btree ("spend_counter_id");
  CREATE INDEX "users_updated_at_idx" ON "users" USING btree ("updated_at");
  CREATE INDEX "users_created_at_idx" ON "users" USING btree ("created_at");
  CREATE UNIQUE INDEX "users_email_idx" ON "users" USING btree ("email");
  CREATE INDEX "users_rels_order_idx" ON "users_rels" USING btree ("order");
  CREATE INDEX "users_rels_parent_idx" ON "users_rels" USING btree ("parent_id");
  CREATE INDEX "users_rels_path_idx" ON "users_rels" USING btree ("path");
  CREATE INDEX "users_rels_users_id_idx" ON "users_rels" USING btree ("users_id");
  CREATE INDEX "usage_logs_api_key_idx" ON "usage_logs" USING btree ("api_key_id");
  CREATE INDEX "usage_logs_user_idx" ON "usage_logs" USING btree ("user_id");
  CREATE INDEX "usage_logs_chat_idx" ON "usage_logs" USING btree ("chat_id");
  CREATE INDEX "usage_logs_request_id_idx" ON "usage_logs" USING btree ("request_id");
  CREATE INDEX "usage_logs_run_id_idx" ON "usage_logs" USING btree ("run_id");
  CREATE INDEX "usage_logs_model_idx" ON "usage_logs" USING btree ("model");
  CREATE INDEX "usage_logs_client_user_id_idx" ON "usage_logs" USING btree ("client_user_id");
  CREATE INDEX "usage_logs_requested_at_idx" ON "usage_logs" USING btree ("requested_at");
  CREATE INDEX "usage_logs_updated_at_idx" ON "usage_logs" USING btree ("updated_at");
  CREATE INDEX "usage_logs_created_at_idx" ON "usage_logs" USING btree ("created_at");
  CREATE INDEX "api_keys_models_order_idx" ON "api_keys_models" USING btree ("order");
  CREATE INDEX "api_keys_models_parent_idx" ON "api_keys_models" USING btree ("parent_id");
  CREATE INDEX "api_keys_owner_idx" ON "api_keys" USING btree ("owner_id");
  CREATE INDEX "api_keys_prefix_idx" ON "api_keys" USING btree ("prefix");
  CREATE UNIQUE INDEX "api_keys_token_hash_idx" ON "api_keys" USING btree ("token_hash");
  CREATE INDEX "api_keys_revoked_at_idx" ON "api_keys" USING btree ("revoked_at");
  CREATE INDEX "api_keys_minted_by_idx" ON "api_keys" USING btree ("minted_by_id");
  CREATE INDEX "api_keys_spend_counter_idx" ON "api_keys" USING btree ("spend_counter_id");
  CREATE INDEX "api_keys_updated_at_idx" ON "api_keys" USING btree ("updated_at");
  CREATE INDEX "api_keys_created_at_idx" ON "api_keys" USING btree ("created_at");
  CREATE UNIQUE INDEX "plugin_ai_policy_spend_key_idx" ON "plugin_ai_policy_spend" USING btree ("key");
  CREATE INDEX "plugin_ai_policy_spend_user_idx" ON "plugin_ai_policy_spend" USING btree ("user_id");
  CREATE INDEX "plugin_ai_policy_spend_api_key_idx" ON "plugin_ai_policy_spend" USING btree ("api_key_id");
  CREATE INDEX "plugin_ai_policy_spend_updated_at_idx" ON "plugin_ai_policy_spend" USING btree ("updated_at");
  CREATE INDEX "plugin_ai_policy_spend_created_at_idx" ON "plugin_ai_policy_spend" USING btree ("created_at");
  CREATE INDEX "chats_user_idx" ON "chats" USING btree ("user_id");
  CREATE INDEX "chats_agent_idx" ON "chats" USING btree ("agent");
  CREATE INDEX "chats_parent_chat_idx" ON "chats" USING btree ("parent_chat_id");
  CREATE INDEX "chats_kind_idx" ON "chats" USING btree ("kind");
  CREATE INDEX "chats_status_idx" ON "chats" USING btree ("status");
  CREATE INDEX "chats_channel_idx" ON "chats" USING btree ("channel");
  CREATE INDEX "chats_external_id_idx" ON "chats" USING btree ("external_id");
  CREATE UNIQUE INDEX "chats_channel_key_idx" ON "chats" USING btree ("channel_key");
  CREATE INDEX "chats_last_message_at_idx" ON "chats" USING btree ("last_message_at");
  CREATE INDEX "chats_updated_at_idx" ON "chats" USING btree ("updated_at");
  CREATE INDEX "chats_created_at_idx" ON "chats" USING btree ("created_at");
  CREATE INDEX "chats_deleted_at_idx" ON "chats" USING btree ("deleted_at");
  CREATE INDEX "messages_chat_idx" ON "messages" USING btree ("chat_id");
  CREATE INDEX "messages_status_idx" ON "messages" USING btree ("status");
  CREATE INDEX "messages_client_nonce_idx" ON "messages" USING btree ("client_nonce");
  CREATE INDEX "messages_updated_at_idx" ON "messages" USING btree ("updated_at");
  CREATE INDEX "messages_created_at_idx" ON "messages" USING btree ("created_at");
  CREATE INDEX "messages_deleted_at_idx" ON "messages" USING btree ("deleted_at");
  CREATE INDEX "frogbot_chat_assets_owner_idx" ON "frogbot_chat_assets" USING btree ("owner_id");
  CREATE INDEX "frogbot_chat_assets_chat_idx" ON "frogbot_chat_assets" USING btree ("chat_id");
  CREATE INDEX "frogbot_chat_assets_updated_at_idx" ON "frogbot_chat_assets" USING btree ("updated_at");
  CREATE INDEX "frogbot_chat_assets_created_at_idx" ON "frogbot_chat_assets" USING btree ("created_at");
  CREATE UNIQUE INDEX "frogbot_chat_assets_filename_idx" ON "frogbot_chat_assets" USING btree ("filename");
  CREATE INDEX "frogbot_chat_assets_original_original_filename_idx" ON "frogbot_chat_assets" USING btree ("original_filename");
  CREATE INDEX "frogbot_chat_turns_updated_at_idx" ON "frogbot_chat_turns" USING btree ("updated_at");
  CREATE INDEX "frogbot_chat_turns_created_at_idx" ON "frogbot_chat_turns" USING btree ("created_at");
  CREATE INDEX "frogbot_chat_turn_events_chat_idx" ON "frogbot_chat_turn_events" USING btree ("chat");
  CREATE INDEX "frogbot_chat_turn_events_turn_id_idx" ON "frogbot_chat_turn_events" USING btree ("turn_id");
  CREATE INDEX "frogbot_chat_turn_events_updated_at_idx" ON "frogbot_chat_turn_events" USING btree ("updated_at");
  CREATE INDEX "frogbot_chat_turn_events_created_at_idx" ON "frogbot_chat_turn_events" USING btree ("created_at");
  CREATE UNIQUE INDEX "chat_messageId_seq_idx" ON "frogbot_chat_turn_events" USING btree ("chat","message_id","seq");
  CREATE INDEX "frogbot_waitpoints_holder_idx" ON "frogbot_waitpoints" USING btree ("holder_id");
  CREATE UNIQUE INDEX "frogbot_waitpoints_token_idx" ON "frogbot_waitpoints" USING btree ("token");
  CREATE INDEX "frogbot_waitpoints_expires_at_idx" ON "frogbot_waitpoints" USING btree ("expires_at");
  CREATE INDEX "frogbot_waitpoints_updated_at_idx" ON "frogbot_waitpoints" USING btree ("updated_at");
  CREATE INDEX "frogbot_waitpoints_created_at_idx" ON "frogbot_waitpoints" USING btree ("created_at");
  CREATE UNIQUE INDEX "jobId_name_idx" ON "frogbot_waitpoints" USING btree ("job_id","name");
  CREATE INDEX "ready_dispatched_status_idx" ON "frogbot_waitpoints" USING btree ("ready","dispatched","status");
  CREATE UNIQUE INDEX "payload_kv_key_idx" ON "payload_kv" USING btree ("key");
  CREATE INDEX "payload_kv_expires_at_idx" ON "payload_kv" USING btree ("expires_at");
  CREATE INDEX "payload_jobs_log_order_idx" ON "payload_jobs_log" USING btree ("_order");
  CREATE INDEX "payload_jobs_log_parent_id_idx" ON "payload_jobs_log" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "payload_jobs_log_parent_uuid_idx" ON "payload_jobs_log" USING btree ("_parent_id","_uuid");
  CREATE INDEX "payload_jobs_completed_at_idx" ON "payload_jobs" USING btree ("completed_at");
  CREATE INDEX "payload_jobs_total_tried_idx" ON "payload_jobs" USING btree ("total_tried");
  CREATE INDEX "payload_jobs_has_error_idx" ON "payload_jobs" USING btree ("has_error");
  CREATE INDEX "payload_jobs_task_slug_idx" ON "payload_jobs" USING btree ("task_slug");
  CREATE INDEX "payload_jobs_queue_idx" ON "payload_jobs" USING btree ("queue");
  CREATE INDEX "payload_jobs_wait_until_idx" ON "payload_jobs" USING btree ("wait_until");
  CREATE INDEX "payload_jobs_processing_until_idx" ON "payload_jobs" USING btree ("processing_until");
  CREATE INDEX "payload_jobs_concurrency_key_idx" ON "payload_jobs" USING btree ("concurrency_key");
  CREATE INDEX "payload_jobs_updated_at_idx" ON "payload_jobs" USING btree ("updated_at");
  CREATE INDEX "payload_jobs_created_at_idx" ON "payload_jobs" USING btree ("created_at");
  CREATE UNIQUE INDEX "payload_jobs_job_id_live_idx" ON "payload_jobs" USING btree ("job_id") WHERE "payload_jobs"."job_id" is not null and "payload_jobs"."completed_at" is null and coalesce("payload_jobs"."has_error", false) = false;
  CREATE INDEX "payload_locked_documents_global_slug_idx" ON "payload_locked_documents" USING btree ("global_slug");
  CREATE INDEX "payload_locked_documents_updated_at_idx" ON "payload_locked_documents" USING btree ("updated_at");
  CREATE INDEX "payload_locked_documents_created_at_idx" ON "payload_locked_documents" USING btree ("created_at");
  CREATE INDEX "payload_locked_documents_rels_order_idx" ON "payload_locked_documents_rels" USING btree ("order");
  CREATE INDEX "payload_locked_documents_rels_parent_idx" ON "payload_locked_documents_rels" USING btree ("parent_id");
  CREATE INDEX "payload_locked_documents_rels_path_idx" ON "payload_locked_documents_rels" USING btree ("path");
  CREATE INDEX "payload_locked_documents_rels_users_id_idx" ON "payload_locked_documents_rels" USING btree ("users_id");
  CREATE INDEX "payload_locked_documents_rels_usage_logs_id_idx" ON "payload_locked_documents_rels" USING btree ("usage_logs_id");
  CREATE INDEX "payload_locked_documents_rels_api_keys_id_idx" ON "payload_locked_documents_rels" USING btree ("api_keys_id");
  CREATE INDEX "payload_locked_documents_rels_plugin_ai_policy_spend_id_idx" ON "payload_locked_documents_rels" USING btree ("plugin_ai_policy_spend_id");
  CREATE INDEX "payload_locked_documents_rels_chats_id_idx" ON "payload_locked_documents_rels" USING btree ("chats_id");
  CREATE INDEX "payload_locked_documents_rels_messages_id_idx" ON "payload_locked_documents_rels" USING btree ("messages_id");
  CREATE INDEX "payload_locked_documents_rels_frogbot_chat_assets_id_idx" ON "payload_locked_documents_rels" USING btree ("frogbot_chat_assets_id");
  CREATE INDEX "payload_locked_documents_rels_frogbot_chat_turns_id_idx" ON "payload_locked_documents_rels" USING btree ("frogbot_chat_turns_id");
  CREATE INDEX "payload_locked_documents_rels_frogbot_chat_turn_events_i_idx" ON "payload_locked_documents_rels" USING btree ("frogbot_chat_turn_events_id");
  CREATE INDEX "payload_locked_documents_rels_frogbot_waitpoints_id_idx" ON "payload_locked_documents_rels" USING btree ("frogbot_waitpoints_id");
  CREATE INDEX "payload_preferences_key_idx" ON "payload_preferences" USING btree ("key");
  CREATE INDEX "payload_preferences_updated_at_idx" ON "payload_preferences" USING btree ("updated_at");
  CREATE INDEX "payload_preferences_created_at_idx" ON "payload_preferences" USING btree ("created_at");
  CREATE INDEX "payload_preferences_rels_order_idx" ON "payload_preferences_rels" USING btree ("order");
  CREATE INDEX "payload_preferences_rels_parent_idx" ON "payload_preferences_rels" USING btree ("parent_id");
  CREATE INDEX "payload_preferences_rels_path_idx" ON "payload_preferences_rels" USING btree ("path");
  CREATE INDEX "payload_preferences_rels_users_id_idx" ON "payload_preferences_rels" USING btree ("users_id");
  CREATE INDEX "payload_migrations_updated_at_idx" ON "payload_migrations" USING btree ("updated_at");
  CREATE INDEX "payload_migrations_created_at_idx" ON "payload_migrations" USING btree ("created_at");
  CREATE INDEX "payload_llm_instructions_entity_slug_idx" ON "payload_llm_instructions" USING btree ("entity_slug");
  CREATE INDEX "payload_llm_instructions_updated_at_idx" ON "payload_llm_instructions" USING btree ("updated_at");
  CREATE INDEX "payload_llm_instructions_created_at_idx" ON "payload_llm_instructions" USING btree ("created_at");
  CREATE INDEX "payload_llm_instructions_rels_order_idx" ON "payload_llm_instructions_rels" USING btree ("order");
  CREATE INDEX "payload_llm_instructions_rels_parent_idx" ON "payload_llm_instructions_rels" USING btree ("parent_id");
  CREATE INDEX "payload_llm_instructions_rels_path_idx" ON "payload_llm_instructions_rels" USING btree ("path");
  CREATE INDEX "payload_llm_instructions_rels_users_id_idx" ON "payload_llm_instructions_rels" USING btree ("users_id");`);
}

export async function down({ db, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "users_models" CASCADE;
  DROP TABLE "users_roles" CASCADE;
  DROP TABLE "users_sessions" CASCADE;
  DROP TABLE "users" CASCADE;
  DROP TABLE "users_rels" CASCADE;
  DROP TABLE "usage_logs" CASCADE;
  DROP TABLE "api_keys_models" CASCADE;
  DROP TABLE "api_keys" CASCADE;
  DROP TABLE "plugin_ai_policy_spend" CASCADE;
  DROP TABLE "chats" CASCADE;
  DROP TABLE "messages" CASCADE;
  DROP TABLE "frogbot_chat_assets" CASCADE;
  DROP TABLE "frogbot_chat_turns" CASCADE;
  DROP TABLE "frogbot_chat_turn_events" CASCADE;
  DROP TABLE "frogbot_waitpoints" CASCADE;
  DROP TABLE "payload_kv" CASCADE;
  DROP TABLE "payload_jobs_log" CASCADE;
  DROP TABLE "payload_jobs" CASCADE;
  DROP TABLE "payload_locked_documents" CASCADE;
  DROP TABLE "payload_locked_documents_rels" CASCADE;
  DROP TABLE "payload_preferences" CASCADE;
  DROP TABLE "payload_preferences_rels" CASCADE;
  DROP TABLE "payload_migrations" CASCADE;
  DROP TABLE "payload_llm_instructions" CASCADE;
  DROP TABLE "payload_llm_instructions_rels" CASCADE;
  DROP TABLE "payload_jobs_stats" CASCADE;
  DROP TYPE "public"."enum_users_models";
  DROP TYPE "public"."enum_users_roles";
  DROP TYPE "public"."enum_usage_logs_operation";
  DROP TYPE "public"."enum_api_keys_models";
  DROP TYPE "public"."enum_chats_kind";
  DROP TYPE "public"."enum_chats_status";
  DROP TYPE "public"."enum_chats_last_outcome";
  DROP TYPE "public"."enum_messages_role";
  DROP TYPE "public"."enum_messages_status";
  DROP TYPE "public"."enum_messages_delivery";
  DROP TYPE "public"."enum_frogbot_chat_turns_state";
  DROP TYPE "public"."enum_frogbot_waitpoints_kind";
  DROP TYPE "public"."enum_frogbot_waitpoints_status";
  DROP TYPE "public"."enum_payload_jobs_log_task_slug";
  DROP TYPE "public"."enum_payload_jobs_log_state";
  DROP TYPE "public"."enum_payload_jobs_log_parent_task_slug";
  DROP TYPE "public"."enum_payload_jobs_task_slug";
  DROP TYPE "public"."enum_payload_llm_instructions_entity_type";`);
}
