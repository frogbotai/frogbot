import type { MongooseAdapter } from '@payloadcms/db-mongodb';

/** The session of the request's transaction, or nothing when it has none or has already ended. */
export async function getSession({
  adapter,
  req,
}: {
  adapter: MongooseAdapter;
  req: Parameters<MongooseAdapter['updateJobs']>[0]['req'];
}): Promise<MongooseAdapter['sessions'][number | string] | undefined> {
  const transactionID = await req?.transactionID;

  if (!transactionID) return;

  const session = adapter.sessions[transactionID];

  if (session && !session.inTransaction()) {
    delete adapter.sessions[transactionID];

    return;
  }

  return session;
}
