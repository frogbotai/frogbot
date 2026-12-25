import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getApiKeyPrefix, hashApiKeyToken } from '@frogbotai/plugin-api-keys';
import { ensureAutonumbers } from 'frogbot/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { RESERVED_TOOL_NAMES } from '../../packages/plugins/plugin-mcp/src/tools.js';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import {
  actorToolName,
  apiKeyHeader,
  apiKeysSlug,
  apiKeyToken,
  articlesSlug,
  customActorApiKeyToken,
  customActorCredentials,
  customStrategyHeader,
  customStrategyName,
  mcpEndpoint,
  memberCredentials,
  memberHeader,
  membersSlug,
  postsSlug,
  resourceMetadataURL,
  restrictedToolName,
  secretsSlug,
  staffNotesSlug,
  staffToolName,
  strategyFailureMessage,
  testCredentials,
  ticketsSlug,
  unknownApiKeyToken,
  usersSlug,
} from './config.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const mathToolName = 'mathHelper_addNumbers';

const builtInTools = [
  'getConfigInfo',
  'countDocuments',
  'createDocuments',
  'findDocuments',
  'getCollectionSchema',
];

type MeBody = {
  user: { id: string | number; email: string; _strategy: string } | null;
};

type JSONSchema = {
  type?: string | string[];
  description?: string;
  minimum?: number;
  maximum?: number;
  anyOf?: JSONSchema[];
  properties?: Record<string, JSONSchema>;
};

type ToolsListBody = {
  jsonrpc: '2.0';
  id: number;
  result: {
    tools: Array<{
      name: string;
      description?: string;
      inputSchema: JSONSchema;
      annotations?: Record<string, unknown>;
    }>;
  };
};

type ToolCallBody = {
  jsonrpc: '2.0';
  id: number;
  result: {
    content: Array<{ type: 'text'; text: string }>;
    isError?: boolean;
    structuredContent?: { schema?: JSONSchema } & Record<string, unknown>;
  };
};

function parseMcpResponse<T>(body: T | string): T {
  const json =
    typeof body === 'string'
      ? (body
          .split('\n')
          .find((line) => line.startsWith('data: '))
          ?.slice(6) ?? body)
      : JSON.stringify(body);

  return JSON.parse(json) as T;
}

function responseHeaders(headers: Headers) {
  const comparable = new Headers(headers);

  comparable.delete('date');
  comparable.delete('x-request-id');

  return Object.fromEntries(comparable);
}

describe('MCP plugin integration', () => {
  let booted: BootedFrogBot;
  let ownerId: string | number;
  let customActorId: string | number;
  let apiKeyId: string | number;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
    await ensureAutonumbers(booted.frogbot);

    const owner = await booted.frogbot.create({
      collection: usersSlug,
      data: testCredentials,
      overrideAccess: true,
    });

    const customActor = await booted.frogbot.create({
      collection: usersSlug,
      data: customActorCredentials,
      overrideAccess: true,
    });

    const apiKey = await booted.frogbot.create({
      collection: apiKeysSlug,
      data: {
        name: 'MCP integration',
        owner: owner.id,
        prefix: getApiKeyPrefix(apiKeyToken),
        tokenHash: hashApiKeyToken(apiKeyToken),
      },
      overrideAccess: true,
    });

    ownerId = owner.id;
    customActorId = customActor.id;
    apiKeyId = apiKey.id;
  });

  afterEach(async () => {
    vi.restoreAllMocks();

    await clearAndSeed(booted.frogbot, 'empty');
  });

  function listTools(token: string, headers: Record<string, string> = {}) {
    return booted.restClient.post<ToolsListBody | string>(
      mcpEndpoint,
      { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
      {
        headers: {
          accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
          ...headers,
        },
      },
    );
  }

  function callTool(name: string, args: Record<string, unknown>, token = apiKeyToken) {
    return booted.restClient.post<ToolCallBody | string>(
      mcpEndpoint,
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name, arguments: args } },
      {
        headers: {
          accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
        },
      },
    );
  }

  function toolText(body: ToolCallBody | string) {
    const { result } = parseMcpResponse<ToolCallBody>(body);

    return {
      isError: result.isError === true,
      text: result.content.map(({ text }) => text).join(''),
    };
  }

  function createDocument(slug: string, data: Record<string, unknown>) {
    return callTool('createDocuments', { slug, documents: [{ data }] });
  }

  async function collectionSchema(slug: string): Promise<JSONSchema> {
    const response = await callTool('getCollectionSchema', { slug });

    return parseMcpResponse<ToolCallBody>(response.body).result.structuredContent?.schema ?? {};
  }

  it('POST /api/mcp lists Payload tools and the custom tool with a persisted API key', async () => {
    const response = await listTools(apiKeyToken);

    expect(response.status).toBe(200);

    const body = parseMcpResponse<ToolsListBody>(response.body);

    expect(body).toMatchObject({ jsonrpc: '2.0', id: 1 });
    expect(body.result.tools.map(({ name }) => name)).toEqual(
      expect.arrayContaining([...builtInTools, actorToolName]),
    );
  });

  it('POST /api/mcp lists FrogBot tools with their JSON Schema, and only Payload built-ins besides', async () => {
    const response = await listTools(apiKeyToken);
    const { tools } = parseMcpResponse<ToolsListBody>(response.body).result;
    const frogbotTools = [actorToolName, staffToolName, mathToolName, 'write_todos'];

    expect(tools.find(({ name }) => name === mathToolName)).toMatchObject({
      description: 'Add the first number and the second number.',
      inputSchema: {
        type: 'object',
        properties: { firstNumber: { type: 'number' }, secondNumber: { type: 'number' } },
      },
    });
    expect(tools.find(({ name }) => name === actorToolName)?.inputSchema.type).toBe('object');
    expect(
      tools
        .map(({ name }) => name)
        .filter((name) => !frogbotTools.includes(name) && !RESERVED_TOOL_NAMES.has(name)),
    ).toEqual([]);
  });

  it("POST /api/mcp lists each tool's annotations, and none for a tool without them", async () => {
    const response = await listTools(apiKeyToken);
    const { tools } = parseMcpResponse<ToolsListBody>(response.body).result;
    const annotations = (name: string) => tools.find((tool) => tool.name === name)?.annotations;

    expect(annotations(actorToolName)).toMatchObject({ readOnlyHint: true, idempotentHint: true });
    expect(annotations(mathToolName)).toMatchObject({ readOnlyHint: true });
    expect(annotations('write_todos')).toBeUndefined();
  });

  it("POST /api/mcp neither lists nor runs a tool whose access rule the key's owner fails", async () => {
    await booted.frogbot.create({
      collection: apiKeysSlug,
      data: {
        name: 'MCP custom actor',
        owner: customActorId as number,
        prefix: getApiKeyPrefix(customActorApiKeyToken),
        tokenHash: hashApiKeyToken(customActorApiKeyToken),
      },
      overrideAccess: true,
    });

    const names = async (token: string) =>
      parseMcpResponse<ToolsListBody>((await listTools(token)).body).result.tools.map(
        ({ name }) => name,
      );

    expect(await names(apiKeyToken)).not.toContain(restrictedToolName);
    expect(await names(customActorApiKeyToken)).toContain(restrictedToolName);

    const denied = await callTool(restrictedToolName, {});

    expect(parseMcpResponse(denied.body)).toMatchObject({
      error: { message: `Tool ${restrictedToolName} not found` },
    });
    expect(toolText((await callTool(restrictedToolName, {}, customActorApiKeyToken)).body)).toEqual(
      { isError: false, text: 'the secret' },
    );
  });

  it('POST /api/mcp runs a piece action as a tool', async () => {
    const response = await callTool(mathToolName, { firstNumber: 2, secondNumber: 3 });

    expect(toolText(response.body)).toEqual({ isError: false, text: '5' });
  });

  it('POST /api/mcp rejects input that does not match the schema', async () => {
    const response = await callTool(mathToolName, { firstNumber: 'two', secondNumber: 3 });
    const { isError, text } = toolText(response.body);

    expect(isError).toBe(true);
    expect(text).toContain(`Input validation error: Invalid arguments for tool ${mathToolName}`);
  });

  it('POST /api/mcp returns an error for a tool that needs a chat', async () => {
    const response = await callTool('write_todos', { todos: [] });

    expect(toolText(response.body)).toEqual({
      isError: true,
      text: expect.stringMatching(
        /^request\.rejected: Todo tools need chat persistence and a current chat\.\n\{/,
      ),
    });
  });

  it("POST /api/mcp lists the app collections the key's user can read, none of FrogBot's", async () => {
    const response = await callTool('getConfigInfo', {});

    expect(response.status).toBe(200);
    expect(toolText(response.body)).toEqual({
      isError: false,
      text: `Collections: ${usersSlug}, ${membersSlug}, ${postsSlug}, ${ticketsSlug}, ${staffNotesSlug}, ${articlesSlug}\nGlobals: none`,
    });
  });

  it('POST /api/mcp refuses FrogBot collections', async () => {
    const response = await callTool('findDocuments', { slug: apiKeysSlug });

    expect(toolText(response.body)).toEqual({
      isError: true,
      text: `Error: MCP access to "findDocuments" is not enabled for collection "${apiKeysSlug}"`,
    });
  });

  it("POST /api/mcp returns an access error for a collection the key's user can't read", async () => {
    await booted.frogbot.create({
      collection: secretsSlug,
      data: { title: 'Hidden' },
      overrideAccess: true,
    });

    const response = await callTool('findDocuments', { slug: secretsSlug });
    const { isError, text } = toolText(response.body);

    expect(isError).toBe(true);
    expect(text).not.toContain('Hidden');
  });

  it('POST /api/mcp describes money, rating and duration fields in the collection schema', async () => {
    const properties = (await collectionSchema(postsSlug)).properties ?? {};
    const pick = (schema: JSONSchema = {}, type: string) =>
      schema.anyOf?.find((option) => option.type === type) ?? schema;

    expect(properties.price?.description).toBe(
      'Retail price (decimal amount in USD, in whole units, not minor units such as cents)',
    );
    expect(pick(properties.price, 'number').minimum).toBe(0);
    expect(properties.cost?.properties?.wholesale?.description).toBe(
      'Decimal amount in EUR, in whole units, not minor units such as cents',
    );
    expect(properties.score?.description).toBe('Whole-number rating from 1 to 5');
    expect(pick(properties.score, 'integer')).toMatchObject({
      type: expect.arrayContaining(['integer']),
      minimum: 1,
      maximum: 5,
    });
    expect(properties.timeSpent?.description).toBe(
      'Duration in whole seconds, for example 5400 for 1 hour 30 minutes',
    );
    expect(pick(properties.timeSpent, 'integer')).toMatchObject({
      type: expect.arrayContaining(['integer']),
    });
  });

  it('POST /api/mcp leaves the autonumber field out of the input schema', async () => {
    const properties = (await collectionSchema(ticketsSlug)).properties ?? {};

    expect(Object.keys(properties)).toContain('title');
    expect(Object.keys(properties)).not.toContain('number');
  });

  it.each([
    ['a negative money amount', { title: 'Negative', price: -3 }],
    ['a fractional rating', { title: 'Half star', score: 3.5 }],
  ])('POST /api/mcp rejects %s without saving', async (_name, data) => {
    const response = await createDocument(postsSlug, data);

    expect(response.status).toBe(200);
    expect(toolText(response.body).isError).toBe(true);

    const { totalDocs } = await booted.frogbot.count({
      collection: postsSlug,
      overrideAccess: true,
    });

    expect(totalDocs).toBe(0);
  });

  it('POST /api/mcp saves a decimal money amount, a rating and a duration', async () => {
    const response = await createDocument(postsSlug, {
      title: 'Rated',
      price: 12.5,
      score: 3,
      timeSpent: 5400,
    });

    expect(toolText(response.body).isError).toBe(false);

    const { docs } = await booted.frogbot.find({ collection: postsSlug, overrideAccess: true });

    expect(
      docs.map(({ title, price, score, timeSpent }) => ({ title, price, score, timeSpent })),
    ).toEqual([{ title: 'Rated', price: 12.5, score: 3, timeSpent: 5400 }]);
  });

  it('POST /api/mcp create sets the number and records the key owner as the author', async () => {
    const response = await createDocument(ticketsSlug, { title: 'Printer', number: 99 });

    expect(toolText(response.body).isError).toBe(false);

    const { docs } = await booted.frogbot.find({
      collection: ticketsSlug,
      depth: 0,
      overrideAccess: true,
    });

    expect(
      docs.map(({ title, number, createdBy, updatedBy }) => ({
        title,
        number,
        createdBy,
        updatedBy,
      })),
    ).toEqual([
      {
        title: 'Printer',
        number: 1,
        createdBy: { relationTo: usersSlug, value: ownerId },
        updatedBy: { relationTo: usersSlug, value: ownerId },
      },
    ]);
  });

  describe('records with trash and drafts', () => {
    const publish = (title: string) =>
      booted.frogbot.create({
        collection: articlesSlug,
        data: { title, _status: 'published' },
        overrideAccess: true,
      });

    const read = async (id: number, options: { draft?: boolean; trash?: boolean } = {}) => {
      const { docs } = await booted.frogbot.find({
        collection: articlesSlug,
        where: { id: { equals: id } },
        overrideAccess: true,
        ...options,
      });

      return docs[0];
    };

    it('POST /api/mcp moves a deleted record to the trash, by id or where', async () => {
      const first = await publish('First');
      const second = await publish('Second');

      const byID = await callTool('deleteDocuments', { slug: articlesSlug, id: String(first.id) });
      const byWhere = await callTool('deleteDocuments', {
        slug: articlesSlug,
        where: { title: { equals: 'Second' } },
      });

      expect(await read(first.id)).toBeUndefined();
      expect((await read(first.id, { trash: true }))?.deletedAt).toEqual(expect.any(String));
      expect((await read(second.id, { trash: true }))?.deletedAt).toEqual(expect.any(String));
      expect(toolText(byID.body)).toEqual({
        isError: false,
        text: JSON.stringify({ ids: [first.id], errors: [] }),
      });
      expect(toolText(byWhere.body)).toEqual({
        isError: false,
        text: JSON.stringify({ ids: [second.id], errors: [] }),
      });
    });

    it('POST /api/mcp will not delete a trashed record for good', async () => {
      const article = await publish('Trashed');

      await callTool('deleteDocuments', { slug: articlesSlug, id: article.id });

      const again = await callTool('deleteDocuments', {
        slug: articlesSlug,
        id: article.id,
        trash: true,
      });

      expect(toolText(again.body).isError).toBe(true);
      expect(await read(article.id, { trash: true })).toMatchObject({ title: 'Trashed' });
    });

    it('POST /api/mcp still deletes for good in a collection without trash', async () => {
      const post = await booted.frogbot.create({
        collection: postsSlug,
        data: { title: 'Gone' },
        overrideAccess: true,
      });

      const response = await callTool('deleteDocuments', { slug: postsSlug, id: post.id });

      expect(toolText(response.body).isError).toBe(false);
      expect(
        (await booted.frogbot.count({ collection: postsSlug, overrideAccess: true })).totalDocs,
      ).toBe(0);
    });

    it('POST /api/mcp saves an update as a draft and leaves the published version alone', async () => {
      const article = await publish('Live');

      const response = await callTool('updateDocument', {
        slug: articlesSlug,
        id: article.id,
        data: { title: 'Draft' },
      });

      expect(toolText(response.body).isError).toBe(false);
      expect(await read(article.id)).toMatchObject({ title: 'Live', _status: 'published' });
      expect(await read(article.id, { draft: true })).toMatchObject({
        title: 'Draft',
        _status: 'draft',
      });
    });

    it('POST /api/mcp trashes and restores a record through an update of deletedAt', async () => {
      const article = await publish('Kept');
      const update = (args: Record<string, unknown>) =>
        callTool('updateDocument', { slug: articlesSlug, id: article.id, ...args });

      const trashed = await update({ data: { deletedAt: new Date().toISOString() } });

      expect(toolText(trashed.body).isError).toBe(false);
      expect(await read(article.id)).toBeUndefined();

      const restored = await update({ trash: true, data: { deletedAt: null } });

      expect(toolText(restored.body).isError).toBe(false);
      expect(await read(article.id)).toMatchObject({ title: 'Kept', _status: 'published' });
    });

    it('POST /api/mcp saves a draft when an edit sends back the deletedAt: null it read', async () => {
      const article = await publish('Live');

      await callTool('updateDocument', {
        slug: articlesSlug,
        id: article.id,
        data: { title: 'Edited', deletedAt: null },
      });

      expect(await read(article.id)).toMatchObject({ title: 'Live', _status: 'published' });
      expect(await read(article.id, { draft: true })).toMatchObject({ title: 'Edited' });
    });

    it("POST /api/mcp publishes an update that sets _status to 'published'", async () => {
      const article = await publish('Live');

      await callTool('updateDocument', {
        slug: articlesSlug,
        id: article.id,
        data: { title: 'Newer', _status: 'published' },
      });

      expect(await read(article.id)).toMatchObject({ title: 'Newer', _status: 'published' });
    });

    it("POST /api/mcp creates a draft unless _status is 'published'", async () => {
      const draft = await createDocument(articlesSlug, {});
      const published = await createDocument(articlesSlug, {
        title: 'Out now',
        _status: 'published',
      });

      const echoed = await callTool('createDocuments', {
        slug: articlesSlug,
        documents: [{ data: { title: 'Out too', _status: 'published' } }],
        draft: true,
      });

      expect([draft, published, echoed].map(({ body }) => toolText(body).isError)).toEqual([
        false,
        false,
        false,
      ]);

      const { docs } = await booted.frogbot.find({
        collection: articlesSlug,
        sort: 'createdAt',
        overrideAccess: true,
      });

      expect(docs.map(({ title, _status }) => ({ title: title ?? null, _status }))).toEqual([
        { title: null, _status: 'draft' },
        { title: 'Out now', _status: 'published' },
        { title: 'Out too', _status: 'published' },
      ]);
    });

    it('POST /api/mcp tells clients that writes save drafts and deletes use the trash', async () => {
      const response = await listTools(apiKeyToken);
      const { tools } = parseMcpResponse<ToolsListBody>(response.body).result;
      const named = (name: string) => tools.find((tool) => tool.name === name);

      expect(named('deleteDocuments')?.description).toContain(
        'In a collection with trash, this moves them to the trash.',
      );

      for (const name of ['createDocuments', 'updateDocument']) {
        expect(named(name)?.inputSchema.properties?.draft).toEqual({
          type: 'boolean',
          default: true,
          description: 'Saves a draft (default). To publish, set _status to published in data.',
        });
      }
    });
  });

  it('POST /api/mcp uses the API-key actor when an earlier custom strategy authenticates the engine request', async () => {
    const headers = {
      [apiKeyHeader]: apiKeyToken,
      [customStrategyHeader]: customActorCredentials.email,
    };

    const me = await booted.restClient.get<MeBody>(`/api/${usersSlug}/me`, { headers });

    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({
      id: customActorId,
      email: customActorCredentials.email,
      _strategy: customStrategyName,
    });
    expect(customActorId).not.toBe(ownerId);

    const tools = await listTools(apiKeyToken, headers);

    expect(tools.status).toBe(200);
    expect(
      parseMcpResponse<ToolsListBody>(tools.body).result.tools.map(({ name }) => name),
    ).toContain(actorToolName);

    const response = await booted.restClient.post<ToolCallBody | string>(
      mcpEndpoint,
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: actorToolName, arguments: {} },
      },
      { headers: { ...headers, accept: 'application/json, text/event-stream' } },
    );

    expect(response.status).toBe(200);

    const body = parseMcpResponse<ToolCallBody>(response.body);

    expect(body).toMatchObject({ jsonrpc: '2.0', id: 2 });
    expect(body.result.isError).not.toBe(true);

    const actor = {
      id: ownerId,
      email: testCredentials.email,
      collection: usersSlug,
      strategy: 'api-key',
      apiKeyId,
    };

    expect(body.result.content).toEqual([{ type: 'text', text: JSON.stringify(actor) }]);
    expect(body.result.structuredContent).toEqual(actor);
  });

  it("POST /api/mcp signs in with the app's own strategy when there is no valid key", async () => {
    const response = await booted.restClient.post<ToolCallBody | string>(
      mcpEndpoint,
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: actorToolName, arguments: {} },
      },
      {
        headers: {
          accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${unknownApiKeyToken}`,
          [customStrategyHeader]: customActorCredentials.email,
        },
      },
    );

    expect(response.status).toBe(200);
    expect(parseMcpResponse<ToolCallBody>(response.body).result.structuredContent).toEqual({
      id: customActorId,
      email: customActorCredentials.email,
      collection: usersSlug,
      strategy: customStrategyName,
    });

    const tools = await listTools(unknownApiKeyToken, {
      [customStrategyHeader]: customActorCredentials.email,
    });

    expect(
      parseMcpResponse<ToolsListBody>(tools.body).result.tools.map(({ name }) => name),
    ).toContain(restrictedToolName);
  });

  it("POST /api/mcp keeps a strategy user's missing collection, as REST does", async () => {
    await booted.frogbot.create({
      collection: membersSlug,
      data: memberCredentials,
      overrideAccess: true,
    });

    await booted.frogbot.create({
      collection: staffNotesSlug,
      data: { title: 'Staff only' },
      overrideAccess: true,
    });

    const headers = {
      accept: 'application/json, text/event-stream',
      [memberHeader]: memberCredentials.email,
      DisableAutologin: 'true',
    };

    const rest = await booted.restClient.get(`/api/${staffNotesSlug}`, { headers });

    expect((await booted.restClient.get(`/api/${postsSlug}`, { headers })).status).toBe(200);
    expect(rest.status).toBe(403);

    const rpc = <T extends ToolCallBody | ToolsListBody>(
      id: number,
      method: string,
      params: Record<string, unknown>,
    ) =>
      booted.restClient.post<T | string>(
        mcpEndpoint,
        { jsonrpc: '2.0', id, method, params },
        { headers },
      );

    const actor = parseMcpResponse<ToolCallBody>(
      (await rpc<ToolCallBody>(2, 'tools/call', { name: actorToolName, arguments: {} })).body,
    ).result.structuredContent;

    const names = parseMcpResponse<ToolsListBody>(
      (await rpc<ToolsListBody>(1, 'tools/list', {})).body,
    ).result.tools.map(({ name }) => name);

    const notes = toolText(
      (
        await rpc<ToolCallBody>(3, 'tools/call', {
          name: 'findDocuments',
          arguments: { slug: staffNotesSlug },
        })
      ).body,
    );

    expect(notes.text).not.toContain('Staff only');
    expect(notes.isError).toBe(true);
    expect(names).toContain(actorToolName);
    expect(names).not.toContain(staffToolName);
    expect(actor).toMatchObject({ email: memberCredentials.email });
    expect(actor?.collection).toBeUndefined();
  });

  it('POST /api/mcp signs in with a login token', async () => {
    const login = await booted.restClient.post<{ token: string }>(
      `/api/${usersSlug}/login`,
      customActorCredentials,
    );

    const response = await booted.restClient.post<ToolCallBody | string>(
      mcpEndpoint,
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: actorToolName, arguments: {} },
      },
      {
        headers: {
          accept: 'application/json, text/event-stream',
          Authorization: `JWT ${login.body.token}`,
        },
      },
    );

    expect(response.status).toBe(200);
    expect(parseMcpResponse<ToolCallBody>(response.body).result.structuredContent).toMatchObject({
      id: customActorId,
      collection: usersSlug,
    });
  });

  it('POST /api/mcp rejects an unknown API key with a link to the sign-in metadata', async () => {
    const response = await listTools(unknownApiKeyToken);

    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toBe(
      `Bearer resource_metadata="${resourceMetadataURL}"`,
    );
  });

  it('POST /api/mcp tells a revoked key it was revoked, as REST does', async () => {
    const revokedAt = '2026-01-01T00:00:00.000Z';

    await booted.frogbot.update({
      collection: apiKeysSlug,
      id: apiKeyId,
      data: { revokedAt },
      overrideAccess: true,
    });

    const message = `API key was revoked at ${revokedAt}. Mint a new one with POST /api/${apiKeysSlug}/mint.`;
    const response = await listTools(apiKeyToken);

    expect(response.status).toBe(401);
    expect(JSON.stringify(response.body)).toContain(message);
    expect(response.headers.get('www-authenticate')).toBe(
      `Bearer resource_metadata="${resourceMetadataURL}", error="invalid_token", error_description="${message}"`,
    );
  });

  it('POST /api/mcp signs in with a later strategy when the API-key strategy throws', async () => {
    const find = booted.frogbot.find.bind(booted.frogbot);

    vi.spyOn(booted.frogbot, 'find').mockImplementation((options) =>
      options.collection === apiKeysSlug
        ? Promise.reject(new Error(strategyFailureMessage))
        : find(options),
    );

    vi.spyOn(booted.frogbot.logger, 'error').mockImplementation(() => undefined);

    const response = await listTools(apiKeyToken, {
      [customStrategyHeader]: customActorCredentials.email,
    });

    expect(response.status).toBe(200);
    expect(
      parseMcpResponse<ToolsListBody>(response.body).result.tools.map(({ name }) => name),
    ).toContain(restrictedToolName);
  });

  it('POST /api/mcp logs strategy failures without changing the normal unauthorized response', async () => {
    const unauthorized = await listTools(unknownApiKeyToken);
    const failure = new Error(strategyFailureMessage);
    const find = booted.frogbot.find.bind(booted.frogbot);
    const findSpy = vi
      .spyOn(booted.frogbot, 'find')
      .mockImplementation((options) =>
        options.collection === apiKeysSlug ? Promise.reject(failure) : find(options),
      );

    const errorLog = vi.spyOn(booted.frogbot.logger, 'error');

    const response = await listTools(apiKeyToken);

    const keyQueries = findSpy.mock.calls.filter(([options]) => options.collection === apiKeysSlug);
    const strategyErrors = errorLog.mock.calls.filter(
      ([, message]) => message === `[frogbot] auth strategy 'api-key' on '${usersSlug}' failed`,
    );

    expect(unauthorized.status).toBe(401);
    expect(response.status).toBe(unauthorized.status);
    expect(response.body).toEqual({
      ...(unauthorized.body as object),
      requestId: expect.stringMatching(/^req_/),
    });
    expect(responseHeaders(response.headers)).toEqual(responseHeaders(unauthorized.headers));
    expect(JSON.stringify(response.body)).not.toContain(strategyFailureMessage);
    expect(JSON.stringify(responseHeaders(response.headers))).not.toContain(strategyFailureMessage);
    expect(keyQueries.length).toBeGreaterThan(0);
    expect(strategyErrors).toHaveLength(keyQueries.length);
    expect(strategyErrors.map(([details]) => details)).toEqual(
      keyQueries.map(() => ({ err: failure })),
    );
  });
});
