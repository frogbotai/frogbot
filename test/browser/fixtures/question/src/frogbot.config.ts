import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { createBraveSearch } from '@frogbotai/piece-brave-search';
import { aiPolicyPlugin } from '@frogbotai/plugin-ai-policy';
import { apiKeysPlugin, mintApiKey } from '@frogbotai/plugin-api-keys';
import {
  aiField,
  autonumberField,
  barcodeField,
  buildConfig,
  createCreatedByField,
  createUpdatedByField,
  definePiece,
  durationField,
  moneyField,
  percentField,
  phoneField,
  ratingField,
  type UIMessage,
  urlField,
} from 'frogbot';
import { aiFieldPaths } from 'frogbot/fields';
import { toPayloadRequest } from 'frogbot/internal';
import { question, updateRecords } from 'frogbot/tools';

import {
  agentSlug,
  aiFieldName,
  aiFieldPath,
  apiKeysSlug,
  approvalsSlug,
  archivesSlug,
  boardFirstLinksSlug,
  boardFirstSlug,
  channelChat,
  channelQuestion,
  chatPicksPreference,
  chatsSlug,
  costKeyName,
  costLogs,
  costsPath,
  dealEditorSlug,
  dealsSlug,
  deliberatorEfforts,
  detailAgentSlugs,
  hiddenSettings,
  insightsPath,
  labelOptions,
  messagesSlug,
  modelPort,
  monthlySpendUSD,
  ownSearchAgentSlug,
  photosSlug,
  pickerAgentSlug,
  projectsSlug,
  reasoningModels,
  reportsPath,
  robotSettings,
  searchAgentSlug,
  searchChatPath,
  searchResults,
  secretsSlug,
  storiesSlug,
  storyStatusOptions,
  tagsSlug,
  tasksSlug,
  timesheetsSlug,
  turnsSlug,
  usageLogsSlug,
  usersSlug,
  verboseEffort,
} from '../shared';
import { cellAccess, cellDrafts, cellKinds } from './cellEdits';
import { todoChatEndpoint } from './todoChat';
import { toolRunEndpoint, toolRunTools } from './toolRun';

const projectStatusOptions = [
  { label: 'Active', value: 'active', color: 'green' as const },
  { label: 'Paused', value: 'paused' },
];

const slack = definePiece({ slug: 'slack', label: 'Slack', actions: [] })({
  slug: channelChat.channelThread.account,
});

const braveSearch = createBraveSearch({ auth: { apiKey: 'browser-placeholder' } });

export default buildConfig({
  secret: process.env.FROGBOT_SECRET || 'browser-question-secret',
  db: sqliteAdapter({ client: { url: process.env.DATABASE_URL || 'file:./frogbot.db' } }),
  typescript: { autoGenerate: false },
  admin: {
    avatar: 'default',
    importMap: { autoGenerate: false },
    components: {
      afterDashboard: ['/components/RootSlots#AfterDashboardSlot'],
      beforeDashboard: ['/components/RootSlots#BeforeDashboardSlot'],
      header: ['/components/RootSlots#HeaderSlot'],
      navItems: [
        '@frogbotai/ui/admin#SearchNavItem',
        { label: 'New Chat', path: `/collections/${chatsSlug}/create`, icon: 'pencil-edit' },
        { label: 'Reports', path: reportsPath, icon: 'home' },
        { label: 'Insights', path: insightsPath, icon: 'home' },
      ],
      navSections: [
        '@frogbotai/ui/admin/rsc#AgentsSection',
        '@frogbotai/ui/admin/rsc#CollectionsSection',
        '@frogbotai/ui/admin/rsc#RecentsSection',
      ],
      views: {
        insights: { Component: '/components/InsightsView#InsightsView', path: insightsPath },
        reports: { Component: '/components/ReportsView#ReportsView', path: reportsPath },
      },
    },
  },
  collections: [
    { slug: usersSlug, auth: true, admin: { useAsTitle: 'email' }, fields: [] },
    { slug: messagesSlug, message: true, admin: { hidden: false }, fields: [] },
    {
      slug: tasksSlug,
      admin: {
        components: {
          edit: {
            views: {
              hidden: {
                Component: '/components/TaskTabs#TaskHiddenView',
                path: '/hidden',
                tab: { condition: ({ req }) => !req.frogbot, href: '/hidden', label: 'Hidden' },
              },
              notes: {
                Component: '/components/TaskTabs#TaskNotesView',
                path: '/notes',
                tab: {
                  condition: ({ req }) => Boolean(req.frogbot),
                  href: '/notes',
                  label: 'Notes',
                },
              },
            },
          },
        },
        description: 'Tasks for the team.',
        useAsTitle: 'title',
        views: [
          {
            type: 'list',
            defaultFields: [
              'title',
              'number',
              'status',
              'channel',
              'createdBy',
              'projectBudget',
              'projectStatus',
              'tagNames',
              aiFieldName,
            ],
            components: {
              actions: ['/components/BoardAction#ListAction'],
              toolbar: ['/components/BoardAction#ListToolbar'],
            },
          },
          {
            type: 'board',
            groupBy: 'status',
            color: 'status',
            defaultFields: [
              'status',
              'channel',
              'labels',
              'progress',
              'score',
              'timeSpent',
              'website',
              'phone',
              'sku',
              'createdBy',
              'projectBudget',
              'projectStatus',
              'tagNames',
              aiFieldName,
            ],
            components: {
              actions: ['/components/BoardAction#BoardAction'],
              toolbar: ['/components/BoardAction#BoardToolbar'],
            },
          },
          {
            type: 'calendar',
            start: 'dueAt',
            end: 'endsAt',
            color: 'status',
            defaultFields: [
              'status',
              'channel',
              'progress',
              'website',
              'createdBy',
              'projectBudget',
              'projectStatus',
              'tagNames',
            ],
          },
          {
            type: 'timeline',
            start: 'dueAt',
            end: 'endsAt',
            groupBy: 'status',
            color: 'status',
            defaultFields: ['title', 'status'],
            modes: ['day', 'week', 'month'],
          },
        ],
      },
      fields: [
        { name: 'title', type: 'text', required: true },
        {
          type: 'row',
          fields: [
            {
              name: 'status',
              type: 'select',
              options: [
                { label: 'Backlog', value: 'backlog' },
                { label: 'Done', value: 'done', color: 'green' },
              ],
            },
            {
              name: 'channel',
              type: 'text',
              admin: {
                components: { Cell: '@frogbotai/ui/admin#FieldCell' },
                custom: { frogbot: { kind: { type: 'channel' } } },
              },
            },
            { name: 'dueAt', type: 'date' },
            { name: 'endsAt', type: 'date' },
          ],
        },
        {
          name: 'labels',
          type: 'select',
          hasMany: true,
          options: labelOptions,
        },
        percentField({ name: 'progress', precision: 1 }),
        ratingField({ name: 'score' }),
        durationField({ name: 'timeSpent', format: 'h:mm' }),
        urlField({ name: 'website' }),
        phoneField({ name: 'phone' }),
        barcodeField({ name: 'sku' }),
        autonumberField({ name: 'number' }),
        createCreatedByField({ overrides: { admin: { hidden: false } } }),
        createUpdatedByField({ overrides: { admin: { hidden: false } } }),
        { name: 'project', type: 'relationship', relationTo: projectsSlug },
        { name: 'tags', type: 'relationship', relationTo: tagsSlug, hasMany: true },
        { name: 'projectBudget', type: 'number', virtual: 'project.budget' },
        {
          name: 'projectStatus',
          type: 'select',
          options: projectStatusOptions,
          virtual: 'project.status',
        },
        { name: 'tagNames', type: 'text', virtual: 'tags.name' },
        { name: 'notes', type: 'text' },
        aiField({
          name: aiFieldName,
          inputs: ['notes'],
          prompt: 'Summarize this task in one sentence.',
          model: 'browser/questioner',
        }),
      ],
      search: { content: { lexical: { fields: ['title', 'notes'] } } },
    },
    {
      slug: projectsSlug,
      admin: { useAsTitle: 'name' },
      fields: [
        { name: 'name', type: 'text', required: true },
        moneyField({ name: 'budget' }),
        { name: 'status', type: 'select', options: projectStatusOptions },
      ],
    },
    { slug: tagsSlug, admin: { useAsTitle: 'name' }, fields: [{ name: 'name', type: 'text' }] },
    {
      slug: secretsSlug,
      access: { read: () => false },
      admin: { useAsTitle: 'name' },
      fields: [{ name: 'name', type: 'text' }],
    },
    {
      slug: storiesSlug,
      trash: true,
      admin: {
        useAsTitle: 'title',
        views: [{ type: 'board', groupBy: 'status', pagination: { defaultLimit: 5 } }],
      },
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'status', type: 'select', options: storyStatusOptions },
      ],
    },
    {
      slug: approvalsSlug,
      admin: {
        useAsTitle: 'title',
        views: [
          { type: 'board', groupBy: 'status' },
          {
            type: 'gallery',
            components: {
              afterCards: ['/components/GalleryCard#AfterCards'],
              beforeCards: ['/components/GalleryCard#BeforeCards'],
              Card: '/components/GalleryCard#ApprovalCard',
            },
          },
        ],
      },
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'status', type: 'select', options: storyStatusOptions },
        { name: 'approver', type: 'text', required: true },
        { name: 'photo', type: 'upload', relationTo: photosSlug },
      ],
    },
    {
      slug: photosSlug,
      file: true,
      fields: [{ name: 'alt', type: 'text' }],
    },
    {
      slug: archivesSlug,
      access: { create: () => false },
      admin: { useAsTitle: 'title', views: [{ type: 'board', groupBy: 'status' }] },
      fields: [
        { name: 'title', type: 'text' },
        { name: 'status', type: 'select', options: storyStatusOptions },
      ],
    },
    {
      slug: boardFirstSlug,
      admin: {
        useAsTitle: 'title',
        views: [{ type: 'board', groupBy: 'status' }, { type: 'list' }],
      },
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'status', type: 'select', options: storyStatusOptions },
      ],
    },
    {
      slug: boardFirstLinksSlug,
      admin: { useAsTitle: 'title' },
      fields: [
        { name: 'title', type: 'text' },
        {
          name: 'card',
          type: 'relationship',
          relationTo: boardFirstSlug,
          admin: { appearance: 'drawer' },
        },
      ],
    },
    cellKinds,
    cellDrafts,
    cellAccess,
    {
      slug: timesheetsSlug,
      enableQueryPresets: true,
      admin: {
        useAsTitle: 'title',
        views: [
          { type: 'board', components: { actions: ['/components/BoardAction#TimesheetAction'] } },
          { type: 'list' },
          { type: 'calendar', start: 'day' },
          { type: 'timeline', start: 'day' },
        ],
      },
      versions: { drafts: true },
      fields: [
        { name: 'title', type: 'text', required: true },
        durationField({ name: 'logged', format: 'h:mm' }),
        { name: 'day', type: 'date' },
      ],
    },
    {
      slug: dealsSlug,
      admin: { hidden: true, useAsTitle: 'title' },
      versions: { drafts: true },
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'closeDate', type: 'date', label: 'Close date' },
        {
          name: 'stage',
          type: 'select',
          options: [
            { label: 'Qualified', value: 'qualified' },
            { label: 'Proposal', value: 'proposal' },
            { label: 'Won', value: 'won' },
          ],
        },
        { name: 'notes', type: 'textarea' },
      ],
    },
  ],
  settings: [
    { ...robotSettings, Component: '/components/RobotSettings#RobotSettings' },
    {
      ...hiddenSettings,
      Component: '/components/RobotSettings#RobotSettings',
      access: () => false,
    },
  ],
  ai: {
    providers: {
      bedrock: {
        region: 'us-east-1',
        accessKeyId: 'browser-access-key',
        secretAccessKey: 'browser-secret-key',
      },
      openrouter: { apiKey: 'browser-openrouter-key' },
      browser: {
        type: 'openai-compatible',
        baseUrl: process.env.BROWSER_MODEL_URL || `http://127.0.0.1:${modelPort}/v1`,
        apiKey: 'browser-provider-key',
        models: [
          { id: 'questioner', mode: 'chat' },
          {
            id: 'thinker',
            mode: 'chat',
            reasoningOptions: [{ type: 'effort', values: ['low', 'high'] }],
          },
          {
            id: reasoningModels.deliberator,
            mode: 'chat',
            reasoningOptions: [{ type: 'effort', values: deliberatorEfforts }],
          },
          {
            id: reasoningModels.sprinter,
            mode: 'chat',
            reasoningOptions: [{ type: 'effort', values: ['high'] }],
          },
          {
            id: reasoningModels.verbose,
            mode: 'chat',
            reasoningOptions: [{ type: 'effort', values: [verboseEffort] }],
          },
        ],
      },
    },
  },
  jobs: { shouldAutoRun: () => false },
  agents: [
    {
      slug: agentSlug,
      profile: {
        name: 'Questioner agent',
        description: 'Asks the right questions before it plans your work.',
        starters: ['Plan a launch', 'Review my brief', 'What should I ask?'],
      },
      model: {
        default: 'browser/questioner',
        options: [
          'browser/questioner',
          'browser/thinker',
          ...Object.values(reasoningModels).map((id) => `browser/${id}` as const),
        ],
      },
      instructions: 'Ask before acting.',
      access: ({ req }) => Boolean(req.user),
      tools: [question, slack, ...toolRunTools],
    },
    {
      slug: dealEditorSlug,
      admin: { page: false },
      model: 'browser/questioner',
      instructions: 'Edit deals.',
      access: ({ req }) => Boolean(req.user),
      tools: [updateRecords({ collections: [dealsSlug], approval: false })],
    },
    {
      slug: detailAgentSlugs.verbose,
      admin: { page: false },
      model: 'browser/questioner',
      instructions: 'Ask before acting.',
      access: ({ req }) => Boolean(req.user),
      tools: toolRunTools,
      chat: { detail: 'verbose' },
    },
    {
      slug: detailAgentSlugs.focus,
      model: 'browser/questioner',
      instructions: 'Ask before acting.',
      access: ({ req }) => Boolean(req.user),
      tools: toolRunTools,
      chat: { detail: 'focus' },
    },
    {
      slug: pickerAgentSlug,
      model: { default: 'browser/questioner', options: '*' },
      instructions: 'Choose a model before acting.',
      access: ({ req }) => Boolean(req.user),
    },
    {
      slug: searchAgentSlug,
      model: 'browser/questioner',
      instructions: 'Search the web.',
      access: ({ req }) => Boolean(req.user),
      tools: [braveSearch.searchWeb],
    },
    {
      slug: ownSearchAgentSlug,
      model: 'browser/questioner',
      instructions: 'Search the web.',
      access: ({ req }) => Boolean(req.user),
      tools: [{ ...braveSearch.searchWeb, component: undefined }],
    },
  ],
  endpoints: [
    toolRunEndpoint,
    todoChatEndpoint,
    {
      path: '/browser/reset',
      method: 'post',
      handler: async (req) => {
        if (!req.user) return new Response(null, { status: 401 });

        for (const collection of [
          messagesSlug,
          chatsSlug,
          turnsSlug,
          tasksSlug,
          projectsSlug,
          tagsSlug,
          timesheetsSlug,
          storiesSlug,
          approvalsSlug,
          photosSlug,
          boardFirstLinksSlug,
          boardFirstSlug,
          dealsSlug,
        ] as const) {
          await req.frogbot.delete({ collection, where: {}, overrideAccess: true, req });
        }

        await req.frogbot.db.deleteMany({
          collection: 'payload-preferences',
          where: {
            or: [
              { key: { equals: chatPicksPreference } },
              { key: { equals: 'chat-detail' } },
              { key: { like: 'collection-' } },
            ],
          },
        });

        return Response.json({ reset: true });
      },
    },
    {
      path: aiFieldPath,
      method: 'post',
      handler: async (req) => {
        if (!req.user) return new Response(null, { status: 401 });

        const { id, status, value, error } = (await req.json?.()) as {
          id: number | string;
          status: string | null;
          value?: string | null;
          error?: string | null;
        };

        const paths = aiFieldPaths(aiFieldName);

        const doc = await req.frogbot.db.updateOne({
          collection: tasksSlug,
          id,
          data: {
            [paths.status]: status,
            [paths.error]: error ?? null,
            ...(value !== undefined && { [aiFieldName]: value }),
          },
          req: toPayloadRequest(req),
        });

        return Response.json({ doc });
      },
    },
    {
      path: searchChatPath,
      method: 'post',
      handler: async (req) => {
        if (!req.user) return new Response(null, { status: 401 });

        const { agent } = (await req.json?.()) as { agent: string };
        const chat = await req.frogbot.create({
          collection: chatsSlug,
          data: { title: 'Frog search', user: req.user.id, agent },
          overrideAccess: true,
          req,
        });

        const messages: Array<Pick<UIMessage, 'id' | 'role' | 'parts'>> = [
          { id: 'search-user-1', role: 'user', parts: [{ type: 'text', text: 'Find tree frogs' }] },
          {
            id: 'search-assistant-1',
            role: 'assistant',
            parts: [
              { type: 'step-start' },
              {
                type: 'tool-brave-search_searchWeb',
                toolCallId: 'search-call-1',
                state: 'output-available',
                input: { query: 'tree frogs', count: 2 },
                output: {
                  type: 'search',
                  query: { original: 'tree frogs', show_strict_warning: false },
                  web: { type: 'search', results: searchResults },
                },
              },
              { type: 'text', text: 'Here is what I found.' },
            ],
          },
        ];

        for (const message of messages) {
          await req.frogbot.create({
            collection: messagesSlug,
            data: { ...message, chat: chat.id },
            overrideAccess: true,
            req,
          });
        }

        return Response.json({ chatId: chat.id });
      },
    },
    {
      path: '/browser/channel-chat',
      method: 'post',
      handler: async (req) => {
        if (!req.user) return new Response(null, { status: 401 });

        const chat = await req.frogbot.create({
          collection: chatsSlug,
          data: { ...channelChat, user: req.user.id, agent: agentSlug },
          overrideAccess: true,
          req,
        });

        const messages: Array<Pick<UIMessage, 'id' | 'role' | 'parts'>> = [
          { id: 'channel-user-1', role: 'user', parts: [{ type: 'text', text: 'Deploy it' }] },
          {
            id: 'channel-assistant-1',
            role: 'assistant',
            parts: [
              { type: 'step-start' },
              {
                type: 'tool-question',
                toolCallId: 'channel-call-1',
                state: 'input-available',
                input: { questions: [channelQuestion] },
              },
            ],
          },
        ];

        for (const message of messages) {
          await req.frogbot.create({
            collection: messagesSlug,
            data: { ...message, chat: chat.id },
            overrideAccess: true,
            req,
          });
        }

        await req.frogbot.create({
          collection: turnsSlug,
          data: { id: String(chat.id), state: 'awaiting' },
          overrideAccess: true,
          req,
        });

        return Response.json({ chatId: chat.id });
      },
    },
    {
      path: costsPath,
      method: 'post',
      handler: async (req) => {
        if (!req.user) return new Response(null, { status: 401 });

        await req.frogbot.delete({
          collection: usageLogsSlug,
          where: { requestId: { in: [costLogs.small.requestId, costLogs.key.requestId] } },
          overrideAccess: true,
          req,
        });

        await req.frogbot.delete({
          collection: apiKeysSlug,
          where: { name: { equals: costKeyName } },
          overrideAccess: true,
          req,
        });

        const key = await mintApiKey({
          req,
          collectionSlug: apiKeysSlug,
          tokenPrefix: 'fb',
          name: costKeyName,
        });

        if (typeof key.id !== 'number') throw new Error('Expected a numeric API key ID.');

        const apiKey = key.id;
        const created: Array<{ id: number | string }> = [];

        for (const entry of [costLogs.small, costLogs.key]) {
          const isKey = entry === costLogs.key;
          const usageLog = await req.frogbot.create({
            collection: usageLogsSlug,
            data: {
              requestId: entry.requestId,
              user: req.user.id,
              model: entry.model,
              operation: 'chat.completions',
              inputTokens: 0,
              outputTokens: 0,
              totalTokens: 0,
              costUSD: entry.costUSD,
              requestedAt: new Date().toISOString(),
              ...(isKey ? { apiKey } : {}),
            },
            overrideAccess: true,
            req,
          });

          created.push(usageLog);
        }

        await req.frogbot.update({
          collection: 'plugin-ai-policy-spend',
          where: { key: { equals: `${usersSlug}:${String(req.user.id)}` } },
          data: { amount: monthlySpendUSD },
          overrideAccess: true,
          req,
        });

        return Response.json({
          userId: req.user.id,
          apiKeyId: key.id,
          usageLogIds: { small: created[0]?.id, key: created[1]?.id },
        });
      },
    },
    {
      path: costsPath,
      method: 'delete',
      handler: async (req) => {
        if (!req.user) return new Response(null, { status: 401 });

        await req.frogbot.delete({
          collection: usageLogsSlug,
          where: { requestId: { in: [costLogs.small.requestId, costLogs.key.requestId] } },
          overrideAccess: true,
          req,
        });

        await req.frogbot.delete({
          collection: apiKeysSlug,
          where: { name: { equals: costKeyName } },
          overrideAccess: true,
          req,
        });

        await req.frogbot.update({
          collection: usersSlug,
          id: req.user.id,
          data: { monthlyBudget: null },
          overrideAccess: true,
          req,
        });

        await req.frogbot.update({
          collection: 'plugin-ai-policy-spend',
          where: { key: { equals: `${usersSlug}:${String(req.user.id)}` } },
          data: { amount: 0 },
          overrideAccess: true,
          req,
        });

        return Response.json({ reset: true });
      },
    },
  ],
  plugins: [aiPolicyPlugin(), apiKeysPlugin()],
});
