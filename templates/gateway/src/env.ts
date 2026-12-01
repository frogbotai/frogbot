import { defineEnv, env, frogbotEnv } from 'frogbot/env';

/**
 * Every setting the app reads from the environment, checked when it starts. A missing or malformed
 * value stops the app with one message that lists them all, instead of failing on the first request.
 */
export const appEnv = defineEnv({
  ...frogbotEnv,

  /** The app's public URL, such as `https://ai.example.com`, for the links in invite and reset emails. */
  serverUrl: env
    .string()
    .requiredWhen((values) => Boolean(values.resendApiKey)),
  /** Run the database migrations, then exit. Set it on the one-off job that runs before a rollout. */
  migrateOnly: env.boolean().default(false),

  /** Bedrock signs in with `AWS_BEARER_TOKEN_BEDROCK`, AWS keys, a profile or an IAM role. */
  awsRegion: env.string().default('us-east-1'),
  openaiApiKey: env.string(),
  anthropicApiKey: env.string(),

  /** Chat attachments go to this private bucket. Without it, they stay on the server's disk. */
  s3Bucket: env.string(),
  s3Region: env.string().requiredWhen((values) => Boolean(values.s3Bucket)),
  /** For S3-compatible storage such as Cloudflare R2 or MinIO. */
  s3Endpoint: env.string(),
  /** Address the bucket as `endpoint/bucket` instead of `bucket.endpoint`, as MinIO usually needs. */
  s3ForcePathStyle: env.boolean().default(false),
  /** Set both keys, or neither to use the AWS default credential chain. */
  s3AccessKeyId: env
    .string()
    .requiredWhen((values) => Boolean(values.s3SecretAccessKey)),
  s3SecretAccessKey: env
    .string()
    .requiredWhen((values) => Boolean(values.s3AccessKeyId)),

  /** Invite and password-reset emails go through Resend. Without a key, they're only logged. */
  resendApiKey: env.string(),
  emailFrom: env
    .string()
    .requiredWhen((values) => Boolean(values.resendApiKey)),
});
