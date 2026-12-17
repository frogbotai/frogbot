import type { Database, FrogBotRequest, SanitizedAuthConfig } from 'frogbot';

type HasKey<T, K extends PropertyKey> = K extends keyof T ? true : false;

export const refusedAuthOptions: [
  HasKey<SanitizedAuthConfig, 'useAPIKey'>,
  HasKey<SanitizedAuthConfig, 'refreshTokens'>,
  HasKey<Database, 'payload'>,
] = [false, false, false];

export function directReads(req: FrogBotRequest) {
  return Promise.all([
    req.frogbot.db.findDistinct({ collection: 'pages', field: 'title', sort: 'title', req }),
    req.frogbot.db.updateJobs({ data: {}, where: { id: { equals: 0 } }, req }),
    req.frogbot.db.findOne({ collection: 'pages', where: {}, req }),
  ]);
}
