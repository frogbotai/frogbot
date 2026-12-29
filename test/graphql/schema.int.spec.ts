import { configToSchema } from '@frogbotai/graphql';
import type { GraphQL } from '@frogbotai/graphql/types';
import { beforeAll, describe, expect, it } from 'vitest';

import config from './config.js';

describe('GraphQL schema from a FrogBot config', () => {
  let schema: GraphQL.GraphQLSchema;

  beforeAll(async () => {
    ({ schema } = await configToSchema(config));
  });

  it('includes user and public built-in collections as queries', () => {
    const queries = Object.keys(schema.getQueryType()!.getFields());

    expect(queries).toEqual(
      expect.arrayContaining(['Posts', 'Users', 'Chats', 'Messages', 'searchPosts']),
    );
  });
});
