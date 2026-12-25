import { quoted, times } from 'frogbot/pieces';
import { z } from 'zod';

import type { Monday } from './client.js';
import { formatColumnValue, type MondayColumnValue, parseColumnValue } from './columns.js';
import { defineAction } from './define.js';

const id = z.string().min(1);
const workspaceId = id.meta({ label: 'Workspace' });
const boardId = id.meta({ label: 'Board' });
const itemId = id.meta({ label: 'Item' });
const columnValues = z.record(z.string(), z.unknown()).meta({ label: 'Column Values' });
const objectOutput = z.record(z.string(), z.unknown());
const writableTypes = new Set([
  'board_relation',
  'checkbox',
  'country',
  'date',
  'dependency',
  'dropdown',
  'email',
  'hour',
  'link',
  'location',
  'long_text',
  'numbers',
  'people',
  'phone',
  'rating',
  'status',
  'text',
  'timeline',
  'week',
  'world_clock',
]);

export async function workspaces({ client, signal }: { client: Monday; signal?: AbortSignal }) {
  const data = await client.query<{ workspaces: Array<{ id: string; name: string }> }>(
    'query { workspaces(limit: 100) { id name } }',
    {},
    signal,
  );

  return data.workspaces.map((workspace) => ({ label: workspace.name, value: workspace.id }));
}

export async function boards({
  input,
  client,
  signal,
}: {
  input: { workspaceId?: string };
  client: Monday;
  signal?: AbortSignal;
}) {
  if (!input.workspaceId) return [];

  const data = await client.query<{ boards: Array<{ id: string; name: string; type: string }> }>(
    'query($workspaceId: ID!) { boards(workspace_ids: [$workspaceId], order_by: created_at) { id name type } }',
    { workspaceId: input.workspaceId },
    signal,
  );

  return data.boards
    .filter((board) => board.type === 'board')
    .map((board) => ({ label: board.name, value: board.id }));
}

async function boardDetails(client: Monday, board: string, signal?: AbortSignal) {
  const data = await client.query<{
    boards: Array<{
      groups: Array<{ id: string; title: string }>;
      columns: Array<{ id: string; title: string; type: string }>;
      items_page: { items: Array<{ id: string; name: string }> };
    }>;
  }>(
    'query($boardId: ID!) { boards(ids: [$boardId]) { groups { id title } columns { id title type } items_page { items { id name } } } }',
    { boardId: board },
    signal,
  );

  return data.boards[0];
}

type BoardArgs = { input: { boardId?: string }; client: Monday; signal?: AbortSignal };

async function chosenBoard({ input, client, signal }: BoardArgs) {
  return input.boardId ? boardDetails(client, input.boardId, signal) : undefined;
}

async function groupOptions(args: BoardArgs) {
  const board = await chosenBoard(args);

  return (board?.groups ?? []).map((group) => ({ label: group.title, value: group.id }));
}

async function itemOptions(args: BoardArgs) {
  const board = await chosenBoard(args);

  return (board?.items_page.items ?? []).map((item) => ({ label: item.name, value: item.id }));
}

const columnOptions =
  (matches: (type: string) => boolean = () => true) =>
  async (args: BoardArgs) => {
    const board = await chosenBoard(args);

    return (board?.columns ?? [])
      .filter((column) => matches(column.type))
      .map((column) => ({ label: column.title, value: column.id }));
  };

const commonOptions = { workspaceId: workspaces, boardId: boards };

async function encodedColumnValues(
  client: Monday,
  board: string,
  values: Record<string, unknown>,
  signal?: AbortSignal,
) {
  const details = await boardDetails(client, board, signal);
  const types = new Map(details?.columns.map((column) => [column.id, column.type]) ?? []);
  const result: Record<string, unknown> = {};

  for (const [column, value] of Object.entries(values)) {
    if (value !== '' && value !== undefined && writableTypes.has(types.get(column) ?? '')) {
      result[column] = formatColumnValue(types.get(column)!, value);
    }
  }

  return JSON.stringify(result);
}

const itemFields =
  'id name column_values(ids: $columnIds) { id type value text ... on ButtonValue { label } ... on StatusValue { label } ... on VoteValue { vote_count } ... on TagsValue { tags { name } } ... on BoardRelationValue { linked_item_ids } ... on DependencyValue { linked_item_ids } ... on WeekValue { start_date end_date } }';

type MondayItem = { id: string; name: string; column_values: MondayColumnValue[] };

type ItemsPage = { boards: Array<{ items_page: { items: MondayItem[] } }> };

function parseItem(item: MondayItem) {
  const result: Record<string, unknown> = { id: item.id, name: item.name };

  for (const column of item.column_values) result[column.id] = parseColumnValue(column);

  return result;
}

async function changeColumns(
  client: Monday,
  variables: { boardId: string; itemId: string; columnValues: string },
  signal?: AbortSignal,
) {
  const data = await client.query<{ change_multiple_column_values: Record<string, unknown> }>(
    'mutation($itemId: ID!, $boardId: ID!, $columnValues: JSON!) { change_multiple_column_values(item_id: $itemId, board_id: $boardId, column_values: $columnValues) { id name } }',
    variables,
    signal,
  );

  return data.change_multiple_column_values;
}

export const createColumn = defineAction({
  slug: 'createColumn',
  label: { en: 'Create column' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.title,
          (title) => `created monday.com column ${title}`,
          'created a monday.com column',
        )
      : `created ${calls.length} monday.com columns`,
  description: 'Create a column on a board.',
  input: z.object({ workspaceId, boardId, title: z.string().min(1), type: z.string().min(1) }),
  output: objectOutput,
  options: commonOptions,
  async run({ input, client, signal }) {
    const data = await client.query<{ create_column: Record<string, unknown> }>(
      'mutation($boardId: ID!, $title: String!, $type: ColumnType!) { create_column(board_id: $boardId, title: $title, column_type: $type) { id } }',
      input,
      signal,
    );

    return data.create_column;
  },
});

export const createGroup = defineAction({
  slug: 'createGroup',
  label: { en: 'Create group' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `created monday.com group ${name}`,
          'created a monday.com group',
        )
      : `created ${calls.length} monday.com groups`,
  description: 'Create a group on a board.',
  input: z.object({ workspaceId, boardId, name: z.string().min(1) }),
  output: objectOutput,
  options: commonOptions,
  async run({ input, client, signal }) {
    const data = await client.query<{ create_group: Record<string, unknown> }>(
      'mutation($boardId: ID!, $name: String!) { create_group(board_id: $boardId, group_name: $name) { id } }',
      input,
      signal,
    );

    return data.create_group;
  },
});

export const createItem = defineAction({
  slug: 'createItem',
  label: { en: 'Create item' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `created monday.com item ${name}`,
          'created a monday.com item',
        )
      : `created ${calls.length} monday.com items`,
  description: 'Create an item on a board.',
  input: z.object({
    workspaceId,
    boardId,
    groupId: id.optional(),
    name: z.string().min(1),
    columnValues,
    createLabelsIfMissing: z.boolean().default(false),
  }),
  output: objectOutput,
  options: { ...commonOptions, groupId: groupOptions, columnValues: columnOptions() },
  async run({ input, client, signal }) {
    const values = await encodedColumnValues(client, input.boardId, input.columnValues, signal);
    const data = await client.query<{ create_item: Record<string, unknown> }>(
      'mutation($name: String!, $boardId: ID!, $groupId: String, $columnValues: JSON, $createLabelsIfMissing: Boolean) { create_item(item_name: $name, board_id: $boardId, group_id: $groupId, column_values: $columnValues, create_labels_if_missing: $createLabelsIfMissing) { id } }',
      { ...input, columnValues: values },
      signal,
    );

    return data.create_item;
  },
});

export const createUpdate = defineAction({
  slug: 'createUpdate',
  label: { en: 'Create update' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'posted a monday.com update' : `posted ${calls.length} monday.com updates`,
  description: 'Create an update on an item.',
  input: z.object({ itemId, body: z.string().min(1) }),
  output: objectOutput,
  async run({ input, client, signal }) {
    const data = await client.query<{ create_update: Record<string, unknown> }>(
      'mutation($itemId: ID!, $body: String!) { create_update(item_id: $itemId, body: $body) { id } }',
      input,
      signal,
    );

    return data.create_update;
  },
});

export const listBoardItems = defineAction({
  slug: 'listBoardItems',
  label: { en: 'List board items' },
  summary: times('listed monday.com board items'),
  description: 'List a board’s items and column values.',
  input: z.object({ workspaceId, boardId, columnIds: z.array(id).optional() }),
  output: z.array(objectOutput),
  options: { ...commonOptions, columnIds: columnOptions() },
  async run({ input, client, signal }) {
    const data = await client.query<ItemsPage>(
      `query($boardId: ID!, $columnIds: [String!]) { boards(ids: [$boardId]) { items_page(query_params: { order_by: { column_id: "__last_updated__", direction: desc } }) { items { ${itemFields} } } } }`,
      input,
      signal,
    );

    return (data.boards[0]?.items_page.items ?? []).map(parseItem);
  },
});

export const getItemColumnValues = defineAction({
  slug: 'getItemColumnValues',
  label: { en: 'Get item column values' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'got monday.com item column values'
      : `got column values for ${calls.length} monday.com items`,
  description: 'Get one item’s column values.',
  input: z.object({ workspaceId, boardId, itemId, columnIds: z.array(id).optional() }),
  output: objectOutput,
  options: { ...commonOptions, itemId: itemOptions, columnIds: columnOptions() },
  async run({ input, client, signal }) {
    const data = await client.query<ItemsPage>(
      `query($boardId: ID!, $itemId: ID!, $columnIds: [String!]) { boards(ids: [$boardId]) { items_page(query_params: { ids: [$itemId] }) { items { ${itemFields} } } } }`,
      input,
      signal,
    );

    const item = data.boards[0]?.items_page.items[0];

    if (!item) throw new Error(`Monday item '${input.itemId}' was not found.`);

    return parseItem(item);
  },
});

export const updateItemColumnValues = defineAction({
  slug: 'updateItemColumnValues',
  label: { en: 'Update item column values' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'updated monday.com item column values'
      : `updated column values on ${calls.length} monday.com items`,
  description: 'Update multiple column values on an item.',
  input: z.object({ workspaceId, boardId, itemId, columnValues }),
  output: objectOutput,
  options: { ...commonOptions, itemId: itemOptions, columnValues: columnOptions() },
  async run({ input, client, signal }) {
    const values = await encodedColumnValues(client, input.boardId, input.columnValues, signal);

    return changeColumns(client, { ...input, columnValues: values }, signal);
  },
});

export const updateItemName = defineAction({
  slug: 'updateItemName',
  label: { en: 'Update item name' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `renamed a monday.com item to ${name}`,
          'renamed a monday.com item',
        )
      : `renamed ${calls.length} monday.com items`,
  description: 'Update an item’s name.',
  input: z.object({ workspaceId, boardId, itemId, name: z.string().min(1) }),
  output: objectOutput,
  options: { ...commonOptions, itemId: itemOptions },
  async run({ input, client, signal }) {
    return changeColumns(
      client,
      { ...input, columnValues: JSON.stringify({ name: input.name }) },
      signal,
    );
  },
});

export const uploadFileToColumn = defineAction({
  slug: 'uploadFileToColumn',
  label: { en: 'Upload file to column' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.fileName,
          (name) => `uploaded ${name} to monday.com`,
          'uploaded a file to monday.com',
        )
      : `uploaded ${calls.length} files to monday.com`,
  description: 'Upload a base64-encoded file to an item’s file column.',
  input: z.object({
    workspaceId,
    boardId,
    itemId,
    columnId: id,
    fileName: z.string().min(1),
    base64: z.base64(),
  }),
  output: objectOutput,
  options: {
    ...commonOptions,
    itemId: itemOptions,
    columnId: columnOptions((type) => type === 'file'),
  },
  async run({ input, client, signal }) {
    return client.upload(input, signal);
  },
});

export const mondayActions = [
  createColumn,
  createGroup,
  createItem,
  createUpdate,
  listBoardItems,
  getItemColumnValues,
  updateItemColumnValues,
  updateItemName,
  uploadFileToColumn,
];
