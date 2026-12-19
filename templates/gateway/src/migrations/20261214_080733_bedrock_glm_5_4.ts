import { MigrateUpArgs, MigrateDownArgs, sql } from '@frogbotai/db-postgres';

export async function up({ db, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "users_models" ALTER COLUMN "value" SET DATA TYPE text;
  DROP TYPE "public"."enum_users_models";
  CREATE TYPE "public"."enum_users_models" AS ENUM('anthropic/claude-haiku-5-5', 'anthropic/claude-sonnet-5-5', 'bedrock/openai.gpt-oss-120b-1:0', 'bedrock/qwen.qwen3-32b-v1:0', 'bedrock/us.amazon.nova-lite-v1:0', 'bedrock/us.anthropic.claude-haiku-5-5', 'bedrock/us.anthropic.claude-sonnet-5-5', 'bedrock/us.zai.glm-5.4', 'openai/gpt-5.4-mini', 'openai/gpt-5.5');
  ALTER TABLE "users_models" ALTER COLUMN "value" SET DATA TYPE "public"."enum_users_models" USING "value"::"public"."enum_users_models";
  ALTER TABLE "api_keys_models" ALTER COLUMN "value" SET DATA TYPE text;
  DROP TYPE "public"."enum_api_keys_models";
  CREATE TYPE "public"."enum_api_keys_models" AS ENUM('anthropic/claude-haiku-5-5', 'anthropic/claude-sonnet-5-5', 'bedrock/openai.gpt-oss-120b-1:0', 'bedrock/qwen.qwen3-32b-v1:0', 'bedrock/us.amazon.nova-lite-v1:0', 'bedrock/us.anthropic.claude-haiku-5-5', 'bedrock/us.anthropic.claude-sonnet-5-5', 'bedrock/us.zai.glm-5.4', 'openai/gpt-5.4-mini', 'openai/gpt-5.5');
  ALTER TABLE "api_keys_models" ALTER COLUMN "value" SET DATA TYPE "public"."enum_api_keys_models" USING "value"::"public"."enum_api_keys_models";`);
}

export async function down({ db, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "users_models" ALTER COLUMN "value" SET DATA TYPE text;
  DROP TYPE "public"."enum_users_models";
  CREATE TYPE "public"."enum_users_models" AS ENUM('anthropic/claude-haiku-5-5', 'anthropic/claude-sonnet-5-5', 'bedrock/openai.gpt-oss-120b-1:0', 'bedrock/qwen.qwen3-32b-v1:0', 'bedrock/us.amazon.nova-lite-v1:0', 'bedrock/us.anthropic.claude-haiku-5-5', 'bedrock/us.anthropic.claude-sonnet-5-5', 'bedrock/zai.glm-5', 'openai/gpt-5.4-mini', 'openai/gpt-5.5');
  ALTER TABLE "users_models" ALTER COLUMN "value" SET DATA TYPE "public"."enum_users_models" USING "value"::"public"."enum_users_models";
  ALTER TABLE "api_keys_models" ALTER COLUMN "value" SET DATA TYPE text;
  DROP TYPE "public"."enum_api_keys_models";
  CREATE TYPE "public"."enum_api_keys_models" AS ENUM('anthropic/claude-haiku-5-5', 'anthropic/claude-sonnet-5-5', 'bedrock/openai.gpt-oss-120b-1:0', 'bedrock/qwen.qwen3-32b-v1:0', 'bedrock/us.amazon.nova-lite-v1:0', 'bedrock/us.anthropic.claude-haiku-5-5', 'bedrock/us.anthropic.claude-sonnet-5-5', 'bedrock/zai.glm-5', 'openai/gpt-5.4-mini', 'openai/gpt-5.5');
  ALTER TABLE "api_keys_models" ALTER COLUMN "value" SET DATA TYPE "public"."enum_api_keys_models" USING "value"::"public"."enum_api_keys_models";`);
}
