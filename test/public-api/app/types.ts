import type { Database, FrogBotRequest, SanitizedAuthConfig } from 'frogbot';

type HasKey<T, K extends PropertyKey> = K extends keyof T ? true : false;

export const refusedAuthOptions: [
  HasKey<SanitizedAuthConfig, 'useAPIKey'>,
  HasKey<SanitizedAuthConfig, 'refreshTokens'>,
  HasKey<Database, 'payload'>,
] = [false, false, false];

export const refusedDatabaseMethods: [
  HasKey<Database, 'createGlobal'>,
  HasKey<Database, 'createGlobalVersion'>,
  HasKey<Database, 'countGlobalVersions'>,
  HasKey<Database, 'findGlobal'>,
  HasKey<Database, 'findGlobalVersions'>,
  HasKey<Database, 'updateGlobal'>,
  HasKey<Database, 'updateGlobalVersion'>,
  HasKey<Database, 'createMigration'>,
] = [false, false, false, false, false, false, false, false];

export function directReads(req: FrogBotRequest) {
  return Promise.all([
    req.frogbot.db.findDistinct({ collection: 'pages', field: 'title', sort: 'title', req }),
    req.frogbot.db.updateJobs({ data: {}, where: { id: { equals: 0 } }, req }),
    req.frogbot.db.findOne({ collection: 'pages', where: {}, req }),
    req.frogbot.db.copy({ collection: 'pages', where: { id: { equals: 0 } }, req }),
    req.frogbot.db.batchProcessing({ operations: [], req }),
    req.frogbot.db.findDocumentLocks?.({ collection: 'pages', where: {}, req }),
  ]);
}
