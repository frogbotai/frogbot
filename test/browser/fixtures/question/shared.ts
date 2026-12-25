import type { OptionColor } from 'frogbot';

export const chatsSlug = 'chats';
export const messagesSlug = 'messages';
export const usersSlug = 'users';
export const tasksSlug = 'tasks';
export const dealsSlug = 'deals';
export const dealEditorSlug = 'deal-editor';
export const aiFieldPath = '/browser/ai-field';
export const aiFieldName = 'summary';
export const timesheetsSlug = 'timesheets';
export const projectsSlug = 'projects';
export const tagsSlug = 'tags';
export const secretsSlug = 'secrets';
export const storiesSlug = 'stories';
export const approvalsSlug = 'approvals';
export const photosSlug = 'photos';
export const archivesSlug = 'archives';
export const boardFirstSlug = 'board-first';
export const boardFirstLinksSlug = 'board-first-links';
export const storyStatusOptions = [
  { label: 'Todo', value: 'todo' },
  { label: 'Doing', value: 'doing' },
  { label: 'Done', value: 'done' },
];
export const labelOptions = (
  ['gray', 'blue', 'green', 'yellow', 'red', 'pink', 'purple'] satisfies OptionColor[]
).map((color) => ({ label: color[0].toUpperCase() + color.slice(1), value: color, color }));
export const reportsPath = '/reports';
export const toolRunPath = '/browser/tool-run-chat';
export const todoChatPath = '/browser/todo-chat';
export const insightsPath = '/insights';
export const robotSettings = { label: 'Robot', path: 'robot' };
export const hiddenSettings = { label: 'Vault', path: 'vault' };
export const agentSlug = 'questioner';
export const pickerAgentSlug = 'picker';
export const detailAgentSlugs = {
  verbose: 'questioner-verbose',
  focus: 'questioner-focus',
} as const;
export const searchAgentSlug = 'searcher';
export const ownSearchAgentSlug = 'own-searcher';
export const searchChatPath = '/browser/search-chat';
export const searchResults = [
  {
    title: 'Tree frog',
    url: 'https://en.wikipedia.org/wiki/Tree_frog',
    description: 'A <strong>tree frog</strong> spends most of its life in trees.',
  },
  { title: 'Frog care', url: 'https://frogs.example/care', description: 'Feeding &amp; housing.' },
];
export const modelPort = Number(process.env.FROGBOT_TEST_PORT_OFFSET ?? 0) + 3129;
export const chatPicksPreference = 'frogbot-chat-picks';
export const turnsSlug = 'frogbot-chat-turns';
export const sliderPath = '/slider';
export const sliderFrameWidth = 288;

export const usageLogsSlug = 'usage-logs';
export const apiKeysSlug = 'api-keys';
export const costsPath = '/browser/costs';
export const costKeyName = 'Browser cost key';
export const costLogs = {
  small: {
    requestId: 'browser-cost-small',
    model: 'browser/cost-small',
    costUSD: 0.00017270000000000002,
  },
  key: { requestId: 'browser-cost-key', model: 'browser/cost-key', costUSD: 0.016455 },
};
export const monthlySpendUSD = 3.25;

export const reasoningModels = {
  deliberator: 'deliberator',
  sprinter: 'sprinter',
  verbose: 'verbose',
} as const;

export const deliberatorEfforts = ['none', 'low', 'medium', 'high', 'xhigh', 'max'];
export const deliberatorLevels = ['Default', 'Off', 'Low', 'Medium', 'High', 'Extra High', 'Max'];
export const verboseEffort = 'exhaustive-multi-pass-deliberation';
export const verboseLevel = 'Exhaustive-multi-pass-deliberation';

export const channelQuestion = {
  header: 'Target',
  question: 'Where should this deploy?',
  options: [{ label: 'Staging' }, { label: 'Production' }],
  custom: false,
};

export const channelChat = {
  title: 'Deploy thread',
  channel: 'slack',
  externalId: '1.000001',
  channelKey: 'slack:browser:1.000001',
  channelThread: {
    account: 'slack',
    thread: {
      _type: 'chat:Thread' as const,
      adapterName: 'slack',
      id: 'slack:C1:1.000001',
      channelId: 'slack:C1',
      isDM: false,
    },
  },
};
export const cellKindsSlug = 'cell-kinds';
export const cellDraftsSlug = 'cell-drafts';
export const cellAccessSlug = 'cell-access';
