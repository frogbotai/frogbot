/**
 * Next.js runs this once when the server starts. With `MIGRATE_ONLY=true`, the container runs the
 * database migrations and exits instead of serving, so a rollout can run them once as a one-off
 * job before any replica starts. See "Deploy" in the README.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { appEnv } = await import('./env');

    if (!appEnv.migrateOnly) return;

    const { runMigrations } = await import('./migrate');

    process.exit((await runMigrations()) ? 0 : 1);
  }
}
