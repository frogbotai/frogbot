import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactNode, useEffect, useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ManifestEntry = {
  slug: string;
  label: string;
  source: 'config';
  defaultModel: string;
  models: string[];
  names?: Partial<Record<string, string>>;
  reasoning?: Record<string, { key: string; label: string }[]>;
  hidden?: true;
};

const gptLevels = [
  { key: 'low', label: 'Low' },
  { key: 'high', label: 'High' },
];

const opusLevels = [
  { key: 'high', label: 'High · 16k' },
  { key: 'max', label: 'Max · 32k' },
];

const mocks = vi.hoisted(() => ({
  chat: vi.fn(({ modelPicker }: { modelPicker?: ReactNode }) => <>{modelPicker}</>),
  getEntityConfig: vi.fn(() => ({ labels: { plural: { en: 'Chats', de: 'Unterhaltungen' } } })),
  getPreference: vi.fn(),
  mountChat: vi.fn(),
  manifest: { defaultAgent: 'general', agents: [] as unknown[] } as {
    defaultAgent: string;
    agents: unknown[];
    pickers?: boolean;
  },
  pathname: '/admin/collections/conversations/create',
  provider: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
  request: vi.fn<(method: string, path: string) => Response | undefined>(),
  setPreference: vi.fn(),
  setStepNav: vi.fn(),
  stepNav: { listeners: new Set<() => void>(), value: [] as unknown[] },
  startRouteTransition: vi.fn((transition: () => void) => transition()),
  toastError: vi.fn(),
}));

function writeStepNav(value: unknown[]) {
  mocks.stepNav.value = value;

  for (const listener of mocks.stepNav.listeners) listener();
}

function setStepNavStable(value: unknown[]) {
  mocks.setStepNav(value);
  writeStepNav(value);
}

vi.mock('@payloadcms/ui', async () => {
  const { useSyncExternalStore } = await import('react');

  return {
    usePathname: () => mocks.pathname,
    useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
    toast: { error: mocks.toastError },
    useConfig: () => ({
      config: { routes: { admin: '/admin' } },
      getEntityConfig: mocks.getEntityConfig,
    }),
    usePreferences: () => ({
      getPreference: mocks.getPreference,
      setPreference: mocks.setPreference,
    }),
    useRouteTransition: () => ({ startRouteTransition: mocks.startRouteTransition }),
    useStepNav: () => ({
      setStepNav: setStepNavStable,
      stepNav: useSyncExternalStore(
        (listener) => {
          mocks.stepNav.listeners.add(listener);

          return () => mocks.stepNav.listeners.delete(listener);
        },
        () => mocks.stepNav.value,
      ),
    }),
    useTranslation: () => ({ i18n: { language: 'en', t: (key: string) => key } }),
  };
});

vi.mock('../../../../../packages/ui/src/chat/agent-selector.js', () => ({
  AgentLabel: ({ agent }: { agent: string }) => <span className="fb-agent-label">{agent}</span>,
  AgentSelector: ({ onAgentChange }: { onAgentChange: (agent: string) => void }) => (
    <button onClick={() => onAgentChange('sales')}>Sales</button>
  ),
}));

vi.mock('../../../../../packages/ui/src/chat/chat.js', () => ({ Chat: mocks.chat }));

vi.mock('../../../../../packages/ui/src/chat/provider.js', () => ({
  ChatProvider: (props: { children: ReactNode; toolRenderers?: unknown }) => {
    mocks.provider(props);

    return props.children;
  },
  useChatProvider: () => ({ loading: false, manifest: mocks.manifest }),
}));

vi.mock('../../../../../packages/ui/src/chat/rest/auth.js', () => {
  const serverManifest = {
    ai: { transcribe: false, speak: false },
    agents: [],
    chat: { enabled: true, chatsSlug: 'conversations', messagesSlug: 'turns' },
  };

  return {
    cookieFetch: (): typeof globalThis.fetch => (input, init) => {
      const method = init?.method ?? 'GET';
      const path = String(input).replace(/^\/api/, '');

      if (path === '/frogbot') return Promise.resolve(Response.json(serverManifest));

      return Promise.resolve(mocks.request(method, path) ?? Response.json({}));
    },
  };
});

const { ChatViewClient } =
  await import('../../../../../packages/ui/src/admin/views/Chat/ChatView.client.js');

const { MessagePart } = await import('../../../../../packages/ui/src/chat/message-part.js');
const { CHAT_MUTATION_EVENT } = await import('../../../../../packages/ui/src/chat/use-chats.js');

const createPath = '/admin/collections/conversations/create';

function agentEntry(slug: string, overrides: Partial<ManifestEntry> = {}): ManifestEntry {
  return {
    slug,
    label: slug,
    source: 'config',
    defaultModel: 'openai/test',
    models: ['openai/test'],
    ...overrides,
  };
}

const reasoningAgent = agentEntry('general', {
  defaultModel: 'openai/gpt-5',
  models: ['openai/gpt-5', 'anthropic/opus', 'openai/gpt-4o'],
  reasoning: { 'openai/gpt-5': gptLevels, 'anthropic/opus': opusLevels },
});

function useManifest(...agents: ManifestEntry[]) {
  mocks.manifest = { defaultAgent: agents[0].slug, agents };
}

function MountedChat(props: { modelPicker?: ReactNode }) {
  useEffect(() => {
    mocks.mountChat();
  }, []);

  return mocks.chat(props);
}

function StepNavOutlet() {
  const stepNav = useSyncExternalStore(
    (listener) => {
      mocks.stepNav.listeners.add(listener);

      return () => mocks.stepNav.listeners.delete(listener);
    },
    () => mocks.stepNav.value,
  ) as { label: ReactNode }[];

  return <nav aria-label="Breadcrumb">{stepNav.map(({ label }) => label)}</nav>;
}

function renderChatView(props: Partial<Parameters<typeof ChatViewClient>[0]> = {}) {
  const view = () => (
    <>
      <StepNavOutlet />
      <ChatViewClient
        agent="general"
        documentPath="/admin/collections/conversations"
        initialMessages={[]}
        {...props}
      />
    </>
  );

  const rendered = render(view());

  const moveTo = (pathname: string) => {
    mocks.pathname = pathname;
    rendered.rerender(view());
  };

  return { ...rendered, moveTo };
}

function lastChatProps() {
  return mocks.chat.mock.calls.at(-1)?.[0] as {
    agent?: string;
    model?: string;
    reasoning?: string;
  };
}

function lastStepNav() {
  return mocks.setStepNav.mock.calls.at(-1)?.[0] as { label: unknown }[] | undefined;
}

function titleOf(stepNav: unknown[] | undefined) {
  const label = (stepNav?.[0] as { label?: { props?: { title?: string } } } | undefined)?.label;

  return label?.props?.title;
}

function stepNavTitle() {
  return titleOf(lastStepNav());
}

function agentPicker() {
  return document.querySelector('.fb-chat-title button');
}

function reportChatId(chatId: string | undefined) {
  const props = mocks.chat.mock.calls.at(-1)![0] as unknown as {
    onChatIdChange: (id: string | undefined) => void;
  };

  act(() => props.onChatIdChange(chatId));
}

function serveChat(chat: { id: string; title?: string }) {
  mocks.request.mockImplementation(() => Response.json({ agent: 'general', ...chat }));
}

function trigger() {
  return screen.findByRole('button', { expanded: false });
}

async function chooseModel(name: string) {
  const user = userEvent.setup();

  await user.click(await trigger());
  await user.click(screen.getByRole('button', { name: /change model$/ }));
  await user.click(screen.getByRole('button', { name }));
  await user.keyboard('{Escape}');
}

describe('ChatViewClient', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({
      addEventListener: vi.fn(),
      matches: false,
      removeEventListener: vi.fn(),
    }));

    mocks.chat.mockClear();
    mocks.mountChat.mockClear();
    mocks.provider.mockClear();
    mocks.pathname = createPath;
    mocks.push.mockClear();
    mocks.refresh.mockClear();
    mocks.request.mockReset();
    mocks.setPreference.mockClear();
    mocks.setStepNav.mockClear();
    mocks.stepNav.value = [];
    mocks.startRouteTransition.mockClear();
    mocks.toastError.mockClear();
    mocks.getPreference.mockReset().mockResolvedValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('renders chat code blocks without a FrogBot theme wrapper', async () => {
    useManifest(agentEntry('general'));

    const { container } = renderChatView({
      slots: {
        Chat: {
          Component: () => (
            <MessagePart
              role="user"
              part={{ type: 'text', text: '```js\nconst x = 1\n```', state: 'done' }}
            />
          ),
        },
      },
    });

    expect(await screen.findByText('const x = 1')).toBeTruthy();
    expect(container.querySelector('.fb-code-block')).not.toBeNull();
    expect(container.querySelector('.fb-theme')).toBeNull();
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it('moves the URL to the first reported chat through the history Next syncs', async () => {
    const replaceState = vi.spyOn(window.history, 'replaceState');

    useManifest(agentEntry('general'));
    renderChatView();

    await waitFor(() => expect(mocks.chat).toHaveBeenCalled());

    expect(lastChatProps()).not.toHaveProperty('chatId');

    reportChatId('chat/1');
    reportChatId('chat/1');

    expect(replaceState).toHaveBeenCalledExactlyOnceWith(
      { frogbotShallowRoute: true },
      '',
      '/admin/collections/conversations/chat%2F1',
    );
    expect(mocks.startRouteTransition).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it('navigates to a different chat reported after the new chat moved to its thread', async () => {
    const replaceState = vi.spyOn(window.history, 'replaceState');

    useManifest(agentEntry('general'));
    renderChatView();

    await waitFor(() => expect(mocks.chat).toHaveBeenCalled());

    reportChatId('chat-1');
    reportChatId('chat-2');

    expect(replaceState).toHaveBeenCalledOnce();
    expect(mocks.startRouteTransition).toHaveBeenCalledOnce();
    expect(mocks.push).toHaveBeenCalledWith('/admin/collections/conversations/chat-2');
  });

  it('starts an empty chat when the route leaves the thread a new chat moved to', async () => {
    useManifest(agentEntry('general'));
    serveChat({ id: 'chat-2', title: 'Plan the launch' });

    const { moveTo } = renderChatView({ slots: { Chat: { Component: MountedChat } } });

    await waitFor(() => expect(mocks.mountChat).toHaveBeenCalledOnce());

    reportChatId('chat-2');
    moveTo('/admin/collections/conversations/chat-2');

    await waitFor(() => expect(stepNavTitle()).toBe('Plan the launch'));

    expect(mocks.mountChat).toHaveBeenCalledOnce();

    moveTo(createPath);

    await waitFor(() => expect(mocks.mountChat).toHaveBeenCalledTimes(2));

    expect(lastChatProps()).not.toHaveProperty('chatId');
    expect(stepNavTitle()).toBeUndefined();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it('labels the thread again after the route syncs to it', async () => {
    useManifest(agentEntry('general'));
    serveChat({ id: 'chat-2', title: 'Plan the launch' });

    const { moveTo } = renderChatView();

    await waitFor(() => expect(mocks.chat).toHaveBeenCalled());

    reportChatId('chat-2');

    await waitFor(() => expect(stepNavTitle()).toBe('Plan the launch'));

    moveTo('/admin/collections/conversations/chat-2');
    act(() => writeStepNav([]));

    await waitFor(() => expect(titleOf(mocks.stepNav.value)).toBe('Plan the launch'));
  });

  it('refreshes a thread URL that history restores without its chat', async () => {
    useManifest(agentEntry('general'));
    mocks.pathname = '/admin/collections/conversations/chat-9';

    renderChatView();

    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce());

    expect(mocks.startRouteTransition).toHaveBeenCalledOnce();
  });

  it('passes the tool renderers of the selected agent to the chat provider', async () => {
    useManifest(agentEntry('general'), agentEntry('sales'));

    const general = [{ kind: 'lookup', render: () => null }];
    const sales = [{ kind: 'lookup', render: () => null }];

    renderChatView({ toolRenderersByAgent: { general, sales } });

    await waitFor(() => expect(mocks.provider.mock.calls.at(-1)?.[0].toolRenderers).toBe(general));

    fireEvent.click(await screen.findByText('Sales'));

    await waitFor(() => expect(mocks.provider.mock.calls.at(-1)?.[0].toolRenderers).toBe(sales));
  });

  it('links a source to its admin page under the Next basePath', async () => {
    vi.stubEnv('NEXT_BASE_PATH', '/app');
    useManifest(agentEntry('general'));

    renderChatView();

    await waitFor(() => expect(mocks.provider).toHaveBeenCalled());

    const { sourceHref } = mocks.provider.mock.calls.at(-1)![0] as {
      sourceHref: (source: { collection: string; id: number | string }) => string;
    };

    expect(sourceHref({ collection: 'posts', id: 'a b' })).toBe(
      '/app/admin/collections/posts/a%20b',
    );
  });

  it("gives link rows icons from the favicon template, by the page's host without www", async () => {
    useManifest(agentEntry('general'));

    renderChatView({ faviconTemplate: 'https://icons.example/{host}.ico?d={host}' });

    await waitFor(() => expect(mocks.provider).toHaveBeenCalled());

    const { faviconUrl } = mocks.provider.mock.calls.at(-1)![0] as {
      faviconUrl: (pageUrl: string) => string | undefined;
    };

    expect(faviconUrl('https://www.frogs.example/a?b')).toBe(
      'https://icons.example/frogs.example.ico?d=frogs.example',
    );
    expect(faviconUrl('not a url')).toBeUndefined();
    expect(faviconUrl('mailto:frog@example.com')).toBeUndefined();
  });

  it('gives link rows no icon service without a favicon template', async () => {
    useManifest(agentEntry('general'));

    renderChatView();

    await waitFor(() => expect(mocks.provider).toHaveBeenCalled());

    expect(mocks.provider.mock.calls.at(-1)![0]).toMatchObject({ faviconUrl: undefined });
  });

  it('renders a stored compaction as a divider with its summary', async () => {
    useManifest(agentEntry('general'));

    renderChatView();

    await waitFor(() => expect(mocks.provider).toHaveBeenCalled());

    const [renderer] = mocks.provider.mock.calls.at(-1)![0].dataRenderers as Array<{
      kind: string;
      render: (props: { part: unknown }) => ReactNode;
    }>;

    expect(renderer.kind).toBe('compaction');

    const { container } = render(
      <>
        {renderer.render({
          part: {
            type: 'data-compaction',
            id: 'part-1',
            data: {
              status: 'completed',
              reason: 'auto',
              summary: '## Objective\n- Talk about frogs.',
              tokens: { input: 4_100, output: 12 },
              keepFrom: 'user-2',
            },
          },
        })}
      </>,
    );

    expect(container.querySelector('[data-part="compaction"]')).toBeTruthy();
    expect(container.textContent).toContain('Chat compacted');
    expect(container.textContent).toContain('Talk about frogs.');
  });

  it('moves an existing chat to another agent and announces the change', async () => {
    const mutated = vi.fn();

    window.addEventListener(CHAT_MUTATION_EVENT, mutated);
    useManifest(agentEntry('general'), agentEntry('sales'));
    serveChat({ id: 'chat-1' });

    renderChatView({ chatId: 'chat-1', initialChat: { id: 'chat-1', agent: 'general' } });

    fireEvent.click(await screen.findByText('Sales'));

    await waitFor(() => expect(mutated).toHaveBeenCalledOnce());

    expect(mocks.request).toHaveBeenCalledWith('PATCH', '/conversations/chat-1');

    window.removeEventListener(CHAT_MUTATION_EVENT, mutated);
  });

  it('shows failed turns as an admin toast instead of an inline error', async () => {
    useManifest(agentEntry('general'));

    renderChatView();
    await waitFor(() => expect(mocks.chat).toHaveBeenCalled());

    const props = mocks.chat.mock.calls.at(-1)?.[0] as {
      errorContent?: unknown;
      onError: (error: Error) => void;
    };

    props.onError(new Error('The AI provider rejected the API key.'));

    expect(props.errorContent).toBe(false);
    expect(mocks.toastError).toHaveBeenCalledWith(
      'The AI provider rejected the API key.',
      expect.anything(),
    );
  });

  it('shows the model selector for a single-model agent with reasoning levels', async () => {
    useManifest(
      agentEntry('general', {
        defaultModel: 'openai/gpt-5',
        models: ['openai/gpt-5'],
        reasoning: { 'openai/gpt-5': gptLevels },
      }),
    );

    renderChatView();

    expect((await trigger()).textContent).toBe('gpt-5 Default');
  });

  it('hides the model selector for a single-model agent without reasoning levels', async () => {
    useManifest(agentEntry('general'));

    renderChatView();

    await waitFor(() => expect(mocks.chat).toHaveBeenCalled());

    expect(screen.queryByRole('button')).toBeNull();
  });

  it('passes manifest names and ID suffix fallbacks to the model selector', async () => {
    const user = userEvent.setup();

    useManifest(
      agentEntry('general', {
        defaultModel: 'bedrock/us.amazon.nova-micro-v1:0',
        models: [
          'bedrock/us.amazon.nova-micro-v1:0',
          'bedrock/anthropic.claude-3-haiku-20240307-v1:0',
          'my-local/plain',
          'smart',
        ],
        names: { 'bedrock/us.amazon.nova-micro-v1:0': 'Nova Micro (US)' },
      }),
    );

    renderChatView();

    expect((await trigger()).textContent).toBe('Nova Micro (US)');

    await user.click(await trigger());

    const list = within(screen.getByRole('dialog'));

    expect(list.getByRole('button', { name: 'Nova Micro (US)' })).toBeTruthy();
    expect(list.getByRole('button', { name: 'plain' })).toBeTruthy();
    expect(list.getByRole('button', { name: 'smart' })).toBeTruthy();
    expect(
      list.getByRole('button', { name: 'anthropic.claude-3-haiku-20240307-v1:0' }),
    ).toBeTruthy();
    expect(
      [...document.querySelectorAll('.fb-model-selector__option-name')].map(
        (name) => name.textContent,
      ),
    ).toEqual(['Nova Micro (US)', 'anthropic.claude-3-haiku-20240307-v1:0', 'plain', 'smart']);
  });

  it('starts a new chat from the saved model and its remembered level', async () => {
    useManifest(reasoningAgent);

    mocks.getPreference.mockResolvedValue({
      agent: 'general',
      model: 'anthropic/opus',
      reasoning: { 'anthropic/opus': 'max' },
    });

    renderChatView();

    expect((await trigger()).textContent).toBe('opus Max · 32k');
    expect(lastChatProps()).toMatchObject({ model: 'anthropic/opus', reasoning: 'max' });
  });

  it('restores the remembered level of the model the user switches to', async () => {
    useManifest(reasoningAgent);

    mocks.getPreference.mockResolvedValue({
      agent: 'general',
      model: 'openai/gpt-5',
      reasoning: { 'openai/gpt-5': 'low', 'anthropic/opus': 'max' },
    });

    renderChatView();

    await chooseModel('opus');

    expect((await trigger()).textContent).toBe('opus Max · 32k');
    expect(lastChatProps()).toMatchObject({ model: 'anthropic/opus', reasoning: 'max' });
  });

  it('keeps the picked model and level when a refetched manifest adds a model', async () => {
    useManifest(reasoningAgent);

    mocks.getPreference.mockResolvedValue({
      agent: 'general',
      model: 'openai/gpt-5',
      reasoning: { 'openai/gpt-5': 'low', 'anthropic/opus': 'max' },
    });

    const { moveTo } = renderChatView();

    await chooseModel('opus');

    useManifest({ ...reasoningAgent, models: [...reasoningAgent.models, 'google/gemini'] });
    moveTo(createPath);

    await act(() => Promise.resolve());

    expect((await trigger()).textContent).toBe('opus Max · 32k');
    expect(lastChatProps()).toMatchObject({ model: 'anthropic/opus', reasoning: 'max' });

    await chooseModel('gemini');

    expect(lastChatProps()).toMatchObject({ model: 'google/gemini' });
  });

  it('falls back to the default model when a refetched manifest drops the picked one', async () => {
    useManifest(reasoningAgent);

    const { moveTo } = renderChatView();

    await chooseModel('opus');

    useManifest({ ...reasoningAgent, models: ['openai/gpt-5', 'openai/gpt-4o'] });
    moveTo(createPath);

    await act(() => Promise.resolve());

    expect(lastChatProps()).toMatchObject({ model: 'openai/gpt-5' });
  });

  it('shows Default after switching to a model without a remembered level', async () => {
    useManifest(reasoningAgent);

    mocks.getPreference.mockResolvedValue({
      agent: 'general',
      model: 'openai/gpt-5',
      reasoning: { 'openai/gpt-5': 'high' },
    });

    renderChatView();

    await chooseModel('opus');

    expect((await trigger()).textContent).toBe('opus Default');
    expect(lastChatProps().reasoning).toBeUndefined();
  });

  it('drops a remembered level the model no longer offers', async () => {
    useManifest(reasoningAgent);

    mocks.getPreference.mockResolvedValue({
      agent: 'general',
      model: 'openai/gpt-5',
      reasoning: { 'openai/gpt-5': 'xhigh' },
    });

    renderChatView();

    expect((await trigger()).textContent).toBe('gpt-5 Default');
    expect(lastChatProps()).toMatchObject({ model: 'openai/gpt-5' });
    expect(lastChatProps().reasoning).toBeUndefined();
  });

  it('remembers a level chosen with the slider for the active model only', async () => {
    const user = userEvent.setup();

    useManifest(reasoningAgent);

    mocks.getPreference.mockResolvedValue({
      agent: 'general',
      model: 'openai/gpt-5',
      reasoning: { 'anthropic/opus': 'max' },
    });

    renderChatView();

    await user.click(await trigger());

    fireEvent.change(screen.getByRole('slider', { name: 'Reasoning' }), {
      target: { value: '2' },
    });

    expect(lastChatProps()).toMatchObject({ model: 'openai/gpt-5', reasoning: 'high' });
    expect(mocks.setPreference).toHaveBeenLastCalledWith('frogbot-chat-picks', {
      agent: 'general',
      model: 'openai/gpt-5',
      reasoning: { 'anthropic/opus': 'max', 'openai/gpt-5': 'high' },
    });
  });

  it('forgets the active model level when the slider returns to Default', async () => {
    const user = userEvent.setup();

    useManifest(reasoningAgent);

    mocks.getPreference.mockResolvedValue({
      agent: 'general',
      model: 'openai/gpt-5',
      reasoning: { 'openai/gpt-5': 'high' },
    });

    renderChatView();

    await user.click(await trigger());

    fireEvent.change(screen.getByRole('slider'), { target: { value: '0' } });

    expect(lastChatProps().reasoning).toBeUndefined();
    expect(mocks.setPreference).toHaveBeenLastCalledWith('frogbot-chat-picks', {
      agent: 'general',
      model: 'openai/gpt-5',
      reasoning: {},
    });
  });

  it('ignores saved preference values that do not parse', async () => {
    useManifest(reasoningAgent);
    mocks.getPreference.mockResolvedValue({ agent: 7, model: ['openai/gpt-5'], reasoning: 'high' });

    renderChatView();

    expect((await trigger()).textContent).toBe('gpt-5 Default');
    expect(lastChatProps()).toMatchObject({ model: 'openai/gpt-5' });
  });

  it('keeps a saved model from the previous preference shape', async () => {
    useManifest(reasoningAgent);
    mocks.getPreference.mockResolvedValue({ agent: 'general', model: 'anthropic/opus' });

    renderChatView();

    expect((await trigger()).textContent).toBe('opus Default');
  });

  it('starts an existing chat at its latest message selection before preferences', async () => {
    useManifest(reasoningAgent);

    mocks.getPreference.mockResolvedValue({
      agent: 'general',
      model: 'openai/gpt-5',
      reasoning: { 'openai/gpt-5': 'low', 'anthropic/opus': 'max' },
    });

    renderChatView({
      chatId: 'chat-1',
      initialSelection: { model: 'anthropic/opus', reasoning: 'high' },
    });

    expect((await trigger()).textContent).toBe('opus High · 16k');
    expect(lastChatProps()).toMatchObject({ model: 'anthropic/opus', reasoning: 'high' });
  });

  it('starts an existing chat at Default when its latest message used Default', async () => {
    useManifest(reasoningAgent);

    mocks.getPreference.mockResolvedValue({
      agent: 'general',
      model: 'openai/gpt-5',
      reasoning: { 'openai/gpt-5': 'high' },
    });

    renderChatView({ chatId: 'chat-1', initialSelection: { model: 'openai/gpt-5' } });

    expect((await trigger()).textContent).toBe('gpt-5 Default');
    expect(lastChatProps().reasoning).toBeUndefined();
  });

  it('falls back to preferences when the chat selection is no longer allowed', async () => {
    useManifest(reasoningAgent);

    mocks.getPreference.mockResolvedValue({
      agent: 'general',
      model: 'anthropic/opus',
      reasoning: { 'anthropic/opus': 'max' },
    });

    renderChatView({
      chatId: 'chat-1',
      initialSelection: { model: 'openai/retired', reasoning: 'high' },
    });

    expect((await trigger()).textContent).toBe('opus Max · 32k');
  });

  it('uses the default when narrowing general removes the saved preference model', async () => {
    useManifest(agentEntry('general'));

    mocks.getPreference.mockResolvedValue({
      agent: 'general',
      model: 'anthropic/opus',
      reasoning: { 'anthropic/opus': 'max' },
    });

    renderChatView();

    await waitFor(() => expect(mocks.chat).toHaveBeenCalled());

    expect(lastChatProps()).toMatchObject({ model: 'openai/test' });
    expect(lastChatProps().reasoning).toBeUndefined();
  });

  it('uses the default when narrowing general removes the existing chat selection', async () => {
    useManifest(agentEntry('general'));

    renderChatView({
      chatId: 'chat-1',
      initialSelection: { model: 'anthropic/opus', reasoning: 'max' },
    });

    await waitFor(() => expect(mocks.chat).toHaveBeenCalled());

    expect(lastChatProps()).toMatchObject({ model: 'openai/test' });
    expect(lastChatProps().reasoning).toBeUndefined();
  });

  it('ignores the chat selection when starting a new chat', async () => {
    useManifest(reasoningAgent);

    renderChatView({ initialSelection: { model: 'anthropic/opus', reasoning: 'max' } });

    expect((await trigger()).textContent).toBe('gpt-5 Default');
  });

  it('navigates to another chat opened from an existing chat', async () => {
    const replaceState = vi.spyOn(window.history, 'replaceState');

    useManifest(agentEntry('general'));

    const initialChat = { id: 'chat-1', agent: 'general', channel: 'slack', channelLabel: 'Slack' };

    renderChatView({ chatId: 'chat-1', initialChat });

    await waitFor(() => expect(mocks.chat).toHaveBeenCalled());

    const props = mocks.chat.mock.calls.at(-1)![0] as unknown as {
      onChatIdChange: (id: string) => void;
    };

    expect(props).toMatchObject({ chatId: 'chat-1', initialChat });

    props.onChatIdChange('chat-1');

    expect(mocks.push).not.toHaveBeenCalled();

    props.onChatIdChange('chat/2');

    expect(mocks.startRouteTransition).toHaveBeenCalledOnce();
    expect(mocks.push).toHaveBeenCalledWith('/admin/collections/conversations/chat%2F2');
    expect(replaceState).not.toHaveBeenCalled();
  });

  it('shows only the logo on the chat home', async () => {
    useManifest(agentEntry('general'));

    renderChatView();

    await waitFor(() => expect(mocks.chat).toHaveBeenCalled());

    expect(stepNavTitle()).toBeUndefined();
  });

  it('titles an existing thread with its name', async () => {
    useManifest(agentEntry('general'));

    renderChatView({
      chatId: 'chat-1',
      initialChat: { id: 'chat-1', agent: 'general', title: 'Quarterly plan' },
    });

    await waitFor(() => expect(stepNavTitle()).toBe('Quarterly plan'));

    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toContain(
      'Quarterly plan',
    );
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it('puts the chat title back when a record in the panel writes its own breadcrumbs', async () => {
    useManifest(agentEntry('general'));

    renderChatView({
      chatId: 'chat-1',
      initialChat: { id: 'chat-1', agent: 'general', title: 'Quarterly plan' },
    });

    await waitFor(() => expect(stepNavTitle()).toBe('Quarterly plan'));

    act(() =>
      writeStepNav([{ label: 'Posts', url: '/admin/collections/posts' }, { label: 'Launch plan' }]),
    );

    await waitFor(() => expect(titleOf(mocks.stepNav.value)).toBe('Quarterly plan'));
  });

  it.each([undefined, '', ' \n\t '])(
    'labels a thread with the blank title %j as Untitled',
    async (title) => {
      useManifest(agentEntry('general'));

      renderChatView({ chatId: 'chat-1', initialChat: { id: 'chat-1', agent: 'general', title } });

      await waitFor(() => expect(stepNavTitle()).toBe('Untitled'));
    },
  );

  it('labels a new chat once its id replaces the create route', async () => {
    const replaceState = vi.spyOn(window.history, 'replaceState');

    useManifest(agentEntry('general'));
    serveChat({ id: 'chat-2', title: 'Plan the launch' });
    renderChatView();

    await waitFor(() => expect(mocks.chat).toHaveBeenCalled());

    reportChatId('chat-2');

    await waitFor(() => expect(stepNavTitle()).toBe('Plan the launch'));

    expect(replaceState).toHaveBeenCalledWith(
      { frogbotShallowRoute: true },
      '',
      '/admin/collections/conversations/chat-2',
    );
    expect(mocks.request).toHaveBeenCalledWith('GET', '/conversations/chat-2?depth=0');
  });

  it('returns to the logo only when a new chat starts after a thread', async () => {
    useManifest(agentEntry('general'));
    serveChat({ id: 'chat-2', title: 'Plan the launch' });
    renderChatView();

    await waitFor(() => expect(mocks.chat).toHaveBeenCalled());

    reportChatId('chat-2');

    await waitFor(() => expect(stepNavTitle()).toBeDefined());

    reportChatId(undefined);

    await waitFor(() => expect(stepNavTitle()).toBeUndefined());
  });

  it('labels the routed thread after the route moves to another chat', async () => {
    useManifest(agentEntry('general'));

    const { rerender } = renderChatView({
      chatId: 'chat-1',
      initialChat: { id: 'chat-1', agent: 'general', title: 'Quarterly plan' },
    });

    await waitFor(() => expect(mocks.chat).toHaveBeenCalled());

    reportChatId(undefined);

    await waitFor(() => expect(stepNavTitle()).toBeUndefined());

    rerender(
      <ChatViewClient
        agent="general"
        chatId="chat-3"
        documentPath="/admin/collections/conversations"
        initialChat={{ id: 'chat-3', agent: 'general', title: 'Hiring plan' }}
        initialMessages={[]}
      />,
    );

    await waitFor(() => expect(stepNavTitle()).toBe('Hiring plan'));
  });

  it('updates the thread title when a chat mutation is announced', async () => {
    useManifest(agentEntry('general'));
    serveChat({ id: 'chat-1', title: 'Generated title' });

    renderChatView({
      chatId: 'chat-1',
      initialChat: { id: 'chat-1', agent: 'general', title: 'Plan the launch' },
    });

    await waitFor(() => expect(stepNavTitle()).toBe('Plan the launch'));

    act(() => {
      window.dispatchEvent(new Event(CHAT_MUTATION_EVENT));
    });

    await waitFor(() => expect(stepNavTitle()).toBe('Generated title'));
  });

  it('labels the thread when a custom chat component replaces the default chat', async () => {
    const CustomChat = vi.fn(() => null);

    useManifest(agentEntry('general'));

    renderChatView({
      chatId: 'chat-1',
      initialChat: { id: 'chat-1', agent: 'general', title: 'Quarterly plan' },
      slots: { Chat: { Component: CustomChat } },
    });

    await waitFor(() => expect(CustomChat).toHaveBeenCalled());

    expect(stepNavTitle()).toBe('Quarterly plan');
    expect(mocks.chat).not.toHaveBeenCalled();
  });

  it('labels the thread before chat preferences load', async () => {
    useManifest(agentEntry('general'));
    mocks.getPreference.mockReturnValue(new Promise(() => {}));

    renderChatView({
      chatId: 'chat-1',
      initialChat: { id: 'chat-1', agent: 'general', title: 'Quarterly plan' },
    });

    await waitFor(() => expect(stepNavTitle()).toBe('Quarterly plan'));

    expect(mocks.chat).not.toHaveBeenCalled();
  });

  it('keeps an open chat on screen on its own agent when a refetch drops that agent', async () => {
    const threadPath = '/admin/collections/conversations/chat-1';

    useManifest(
      agentEntry('general', { defaultModel: 'openai/gpt-5', models: ['openai/gpt-5'] }),
      agentEntry('sales', { defaultModel: 'anthropic/opus', models: ['anthropic/opus'] }),
    );

    mocks.pathname = threadPath;
    mocks.request.mockImplementation(() => Response.json({ id: 'chat-1', agent: 'sales' }));

    const { moveTo } = renderChatView({
      agent: 'sales',
      chatId: 'chat-1',
      initialChat: { id: 'chat-1', agent: 'sales' },
    });

    await waitFor(() => expect(lastChatProps()).toMatchObject({ agent: 'sales' }));

    useManifest(agentEntry('general', { defaultModel: 'openai/gpt-5', models: ['openai/gpt-5'] }));
    mocks.chat.mockClear();
    moveTo(threadPath);
    await act(() => Promise.resolve());

    await waitFor(() => expect(mocks.chat).toHaveBeenCalled());

    expect(mocks.chat.mock.calls.map(([props]) => (props as { agent: string }).agent)).toEqual(
      expect.not.arrayContaining(['general']),
    );
    expect(lastChatProps()).toMatchObject({ agent: 'sales', chatId: 'chat-1' });
  });

  it('does not unmount an open chat, and its draft, when a refetch drops its agent', async () => {
    const threadPath = '/admin/collections/conversations/chat-1';
    const unmounted = vi.fn();

    function DraftChat(props: { modelPicker?: ReactNode }) {
      useEffect(() => unmounted, []);

      return mocks.chat(props);
    }

    useManifest(agentEntry('general'), agentEntry('sales'));
    mocks.pathname = threadPath;
    mocks.request.mockImplementation(() => Response.json({ id: 'chat-1', agent: 'sales' }));

    const { moveTo } = renderChatView({
      agent: 'sales',
      chatId: 'chat-1',
      slots: { Chat: { Component: DraftChat } },
      initialChat: { id: 'chat-1', agent: 'sales' },
    });

    await waitFor(() => expect(lastChatProps()).toMatchObject({ agent: 'sales' }));

    useManifest(agentEntry('general'));
    moveTo(threadPath);
    await act(() => Promise.resolve());

    expect(unmounted).not.toHaveBeenCalled();
  });

  it('does not unmount a new chat, and its draft, when a refetch drops its agent', async () => {
    const unmounted = vi.fn();

    function DraftChat(props: { modelPicker?: ReactNode }) {
      useEffect(() => unmounted, []);

      return mocks.chat(props);
    }

    useManifest(agentEntry('sales'), agentEntry('general'));

    const { moveTo } = renderChatView({
      agent: 'sales',
      slots: { Chat: { Component: DraftChat } },
    });

    await waitFor(() => expect(lastChatProps()).toMatchObject({ agent: 'sales' }));

    useManifest(agentEntry('general'));
    moveTo(createPath);
    await act(() => Promise.resolve());

    expect(lastChatProps()).toMatchObject({ agent: 'general' });
    expect(unmounted).not.toHaveBeenCalled();
  });

  describe('on a page locked to one agent', () => {
    const basePath = '/admin/agents/sales';
    const locked = {
      agent: 'sales',
      documentPath: basePath,
      lockedAgent: true,
      newChatPath: basePath,
    };

    beforeEach(() => {
      mocks.pathname = basePath;
    });

    it('shows the agent as plain text in place of the picker, and its home on a new chat', async () => {
      const { AgentHome } = await import('../../../../../packages/ui/src/chat/agent-home.js');

      useManifest(agentEntry('general'), agentEntry('sales'));
      renderChatView(locked);

      await waitFor(() => expect(lastChatProps()).toMatchObject({ agent: 'sales' }));

      expect(agentPicker()).toBeNull();
      expect(document.querySelector('.fb-chat-title .fb-agent-label')?.textContent).toBe('sales');
      expect((lastChatProps() as { greeting?: unknown }).greeting).toBe(AgentHome);
    });

    it('stays on its agent whatever agent New chat last picked', async () => {
      useManifest(agentEntry('general'), agentEntry('sales'));
      mocks.getPreference.mockResolvedValue({ agent: 'general', model: 'openai/test' });

      renderChatView(locked);

      await waitFor(() => expect(lastChatProps()).toMatchObject({ agent: 'sales' }));
    });

    it("keeps New chat's saved agent when the person picks a model here", async () => {
      useManifest(agentEntry('general'), { ...reasoningAgent, slug: 'sales', label: 'sales' });
      mocks.getPreference.mockResolvedValue({ agent: 'general' });

      renderChatView(locked);
      await chooseModel('opus');

      expect(mocks.setPreference).toHaveBeenLastCalledWith('frogbot-chat-picks', {
        agent: 'general',
        model: 'anthropic/opus',
        reasoning: {},
      });
    });

    it('moves the URL to the new chat under the agent page', async () => {
      const replaceState = vi.spyOn(window.history, 'replaceState');

      useManifest(agentEntry('general'), agentEntry('sales'));
      renderChatView(locked);

      await waitFor(() => expect(mocks.chat).toHaveBeenCalled());
      reportChatId('chat-9');

      expect(replaceState).toHaveBeenCalledExactlyOnceWith(
        { frogbotShallowRoute: true },
        '',
        '/admin/agents/sales/chat-9',
      );
      expect(mocks.refresh).not.toHaveBeenCalled();
    });

    it('never switches to the default agent when its agent leaves the manifest', async () => {
      useManifest(agentEntry('general'));
      renderChatView(locked);

      await waitFor(() => expect(mocks.chat).toHaveBeenCalled());
      await act(() => Promise.resolve());

      expect(lastChatProps()).toMatchObject({ agent: 'sales' });
      expect(lastChatProps()).not.toHaveProperty('model');
    });
  });

  describe('with a chat home from ai.chat', () => {
    const coordinator = { ...reasoningAgent, slug: 'coordinator', label: 'coordinator' };

    it('falls back to the default agent when the saved pick is no longer listed', async () => {
      mocks.manifest = { defaultAgent: 'coordinator', agents: [agentEntry('writer'), coordinator] };
      mocks.getPreference.mockResolvedValue({ agent: 'helper', model: 'openai/test' });

      renderChatView({ agent: 'helper' });

      await waitFor(() =>
        expect(lastChatProps()).toMatchObject({ agent: 'coordinator', model: 'openai/gpt-5' }),
      );
    });

    it('renders no agent, model or reasoning picker and ignores saved picks with pickers: false', async () => {
      mocks.manifest = {
        defaultAgent: 'coordinator',
        agents: [agentEntry('writer'), coordinator],
        pickers: false,
      };

      mocks.getPreference.mockResolvedValue({
        agent: 'writer',
        model: 'openai/test',
        reasoning: { 'openai/gpt-5': 'high' },
      });

      renderChatView({ agent: 'writer' });

      await waitFor(() =>
        expect(lastChatProps()).toMatchObject({ agent: 'coordinator', model: 'openai/gpt-5' }),
      );

      expect(lastChatProps().reasoning).toBeUndefined();
      expect(screen.queryByRole('button')).toBeNull();
      expect(mocks.setPreference).not.toHaveBeenCalled();
    });

    it('hides the single-model reasoning picker with pickers: false', async () => {
      mocks.manifest = {
        defaultAgent: 'general',
        agents: [
          agentEntry('general', {
            defaultModel: 'openai/gpt-5',
            models: ['openai/gpt-5'],
            reasoning: { 'openai/gpt-5': gptLevels },
          }),
        ],
        pickers: false,
      };

      renderChatView();

      await waitFor(() => expect(lastChatProps()).toMatchObject({ model: 'openai/gpt-5' }));

      expect(screen.queryByRole('button')).toBeNull();
    });

    it('opens an existing chat of a hidden or subagent agent on that agent, not on defaultAgent', async () => {
      mocks.manifest = { defaultAgent: 'coordinator', agents: [coordinator] };
      serveChat({ id: 'chat-1' });

      renderChatView({ agent: 'helper', chatId: 'chat-1' });

      await waitFor(() =>
        expect(lastChatProps()).toMatchObject({ agent: 'helper', chatId: 'chat-1' }),
      );

      expect(mocks.chat.mock.calls.map(([props]) => (props as { agent: string }).agent)).toEqual(
        expect.not.arrayContaining(['coordinator']),
      );
      expect(agentPicker()).toBeNull();
      expect(lastChatProps()).toHaveProperty('readonlyNotice');
    });

    it('opens an existing chat of a hidden agent with its composer, and keeps the agent out of the picker', async () => {
      mocks.manifest = {
        defaultAgent: 'coordinator',
        agents: [coordinator, agentEntry('drafts', { hidden: true }), agentEntry('writer')],
      };

      serveChat({ id: 'chat-1' });

      renderChatView({ agent: 'drafts', chatId: 'chat-1' });

      await waitFor(() =>
        expect(lastChatProps()).toMatchObject({ agent: 'drafts', chatId: 'chat-1' }),
      );

      expect(lastChatProps()).not.toHaveProperty('readonlyNotice');

      await waitFor(() => expect(agentPicker()).not.toBeNull());
    });

    it('never opens New chat on a hidden agent, even from a saved pick', async () => {
      mocks.manifest = {
        defaultAgent: 'coordinator',
        agents: [agentEntry('drafts', { hidden: true }), coordinator],
      };

      mocks.getPreference.mockResolvedValue({ agent: 'drafts', model: 'openai/test' });

      renderChatView({ agent: 'drafts' });

      await waitFor(() => expect(lastChatProps()).toMatchObject({ agent: 'coordinator' }));
    });

    it('shows a no-agents notice instead of a blank page when the person may use no agent', async () => {
      mocks.manifest = { defaultAgent: '', agents: [] };

      renderChatView();

      await waitFor(() => expect(mocks.chat).toHaveBeenCalled());

      const { readonlyNotice } = lastChatProps() as { readonlyNotice?: ReactNode };

      render(<>{readonlyNotice}</>);

      expect(screen.getByText('No agents are available to you yet.')).toBeTruthy();
      expect(lastChatProps()).not.toHaveProperty('chatId');
      expect(agentPicker()).toBeNull();
    });

    it('offers a New chat link from a read-only chat and gives a reason that fits any refusal', async () => {
      mocks.manifest = { defaultAgent: 'coordinator', agents: [coordinator] };
      serveChat({ id: 'chat-1' });

      renderChatView({ agent: 'helper', chatId: 'chat-1' });

      await waitFor(() => expect(lastChatProps()).toHaveProperty('readonlyNotice'));

      const { readonlyNotice } = lastChatProps() as { readonlyNotice?: ReactNode };

      render(<>{readonlyNotice}</>);

      expect(screen.getByText('This chat is read-only.')).toBeTruthy();
      expect(screen.getByRole('link', { name: 'New chat' }).getAttribute('href')).toBe(createPath);
    });

    it('offers to restore a chat in the trash instead of a composer, and opens it once restored', async () => {
      const mutated = vi.fn();

      window.addEventListener(CHAT_MUTATION_EVENT, mutated);
      serveChat({ id: 'chat-1' });
      renderChatView({ chatId: 'chat-1', trashed: true });

      await waitFor(() => expect(lastChatProps()).toHaveProperty('readonlyNotice'));

      const { readonlyNotice } = lastChatProps() as { readonlyNotice?: ReactNode };

      render(<>{readonlyNotice}</>);

      const restore = screen.getByRole<HTMLButtonElement>('button', { name: 'Restore' });

      mocks.request.mockReturnValueOnce(
        Response.json({ errors: [{ message: 'The host is full.' }] }, { status: 503 }),
      );

      fireEvent.click(restore);

      await waitFor(() => expect(mocks.toastError).toHaveBeenCalledOnce());

      expect(restore.disabled).toBe(false);
      expect(mocks.push).not.toHaveBeenCalled();

      fireEvent.click(restore);

      await waitFor(() =>
        expect(mocks.push).toHaveBeenCalledWith('/admin/collections/conversations/chat-1'),
      );

      expect(mocks.request).toHaveBeenCalledWith('PATCH', '/conversations/chat-1?trash=true');
      expect(mutated).toHaveBeenCalledOnce();

      window.removeEventListener(CHAT_MUTATION_EVENT, mutated);
    });

    it('opens New chat from a read-only chat with a client-side route change, and leaves modified clicks to the browser', async () => {
      mocks.manifest = { defaultAgent: 'coordinator', agents: [coordinator] };
      serveChat({ id: 'chat-1' });

      renderChatView({ agent: 'helper', chatId: 'chat-1' });

      await waitFor(() => expect(lastChatProps()).toHaveProperty('readonlyNotice'));

      const { readonlyNotice } = lastChatProps() as { readonlyNotice?: ReactNode };

      render(<>{readonlyNotice}</>);

      const link = screen.getByRole('link', { name: 'New chat' });
      const stopBrowserNavigation = (event: Event) => event.preventDefault();

      window.addEventListener('click', stopBrowserNavigation);
      fireEvent.click(link, { metaKey: true });
      window.removeEventListener('click', stopBrowserNavigation);

      expect(mocks.push).not.toHaveBeenCalled();

      fireEvent.click(link);

      expect(mocks.push).toHaveBeenCalledWith(createPath);
    });

    it("keeps the app's greeting and message actions on the no-agents and read-only screens", async () => {
      const Greeting = () => null;
      const Actions = () => null;

      mocks.manifest = { defaultAgent: '', agents: [] };

      renderChatView({
        slots: { Greeting: { Component: Greeting }, UserMessageActions: { Component: Actions } },
      });

      await waitFor(() => expect(lastChatProps()).toHaveProperty('readonlyNotice'));

      expect(lastChatProps()).toHaveProperty('greeting');
      expect(lastChatProps()).toHaveProperty('userMessageActions', expect.any(Function));
    });

    it('moves an existing chat to another agent without changing what New chat opens', async () => {
      useManifest(agentEntry('general'), agentEntry('sales'));
      serveChat({ id: 'chat-1' });

      renderChatView({ chatId: 'chat-1', initialChat: { id: 'chat-1', agent: 'general' } });

      fireEvent.click(await screen.findByText('Sales'));

      await waitFor(() => expect(lastChatProps()).toMatchObject({ agent: 'sales' }));

      expect(mocks.request).toHaveBeenCalledWith('PATCH', '/conversations/chat-1');
      expect(mocks.setPreference).not.toHaveBeenCalled();
    });

    it('shows a toast when the server refuses moving a chat to another agent', async () => {
      useManifest(agentEntry('general'), agentEntry('sales'));

      mocks.request.mockImplementation((method) =>
        method === 'PATCH'
          ? Response.json(
              { errors: [{ message: "Access denied for agent 'sales'." }] },
              { status: 403 },
            )
          : Response.json({ id: 'chat-1', agent: 'general' }),
      );

      renderChatView({ chatId: 'chat-1', initialChat: { id: 'chat-1', agent: 'general' } });

      fireEvent.click(await screen.findByText('Sales'));

      await waitFor(() => expect(mocks.toastError).toHaveBeenCalledOnce());

      expect(lastChatProps()).toMatchObject({ agent: 'general' });
    });

    it('names the default agent in the composer placeholder with pickers: false', async () => {
      mocks.manifest = {
        defaultAgent: 'coordinator',
        agents: [{ ...coordinator, label: 'Trendy' }],
        pickers: false,
      };

      renderChatView({ agent: 'coordinator' });

      await waitFor(() => expect(lastChatProps()).toMatchObject({ placeholder: 'Message Trendy' }));
    });

    it('keeps the composer placeholder an app passes with pickers: false', async () => {
      mocks.manifest = { defaultAgent: 'coordinator', agents: [coordinator], pickers: false };

      renderChatView({
        agent: 'coordinator',
        slots: { Chat: { Component: mocks.chat, clientProps: { placeholder: 'Ask Trend' } } },
      });

      await waitFor(() => expect(lastChatProps()).toMatchObject({ placeholder: 'Ask Trend' }));
    });

    it('opens an existing chat on its own agent with pickers: false', async () => {
      mocks.manifest = {
        defaultAgent: 'coordinator',
        agents: [coordinator, agentEntry('writer')],
        pickers: false,
      };

      serveChat({ id: 'chat-1' });

      renderChatView({ agent: 'writer', chatId: 'chat-1' });

      await waitFor(() => expect(lastChatProps()).toMatchObject({ agent: 'writer' }));

      expect(screen.queryByRole('button')).toBeNull();
    });
  });

  describe('slots', () => {
    it('replaces the chat title, which gets the agent picker and the title', async () => {
      useManifest(agentEntry('general'), agentEntry('sales'));

      function ProjectTitle({ agentPicker, title }: { agentPicker?: ReactNode; title?: string }) {
        return (
          <div>
            Q4 launch {agentPicker} {title}
          </div>
        );
      }

      renderChatView({
        chatId: 'chat-1',
        initialChat: { id: 'chat-1', agent: 'general', title: 'Quarterly plan' },
        slots: { ChatTitle: { Component: ProjectTitle } },
      });

      const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });

      await waitFor(() => expect(nav.textContent).toContain('Q4 launch'));

      expect(nav.textContent).toContain('Quarterly plan');
      expect(within(nav).getByRole('button', { name: 'Sales' })).toBeTruthy();
    });

    it('removes the agent picker when its replacement renders nothing', async () => {
      useManifest(agentEntry('general'), agentEntry('sales'));

      renderChatView({ slots: { AgentPicker: { Component: () => null } } });

      await waitFor(() => expect(mocks.chat).toHaveBeenCalled());

      expect(screen.queryByRole('button', { name: 'Sales' })).toBeNull();
    });

    it('gives a replacement agent picker the chosen agent and the way to change it', async () => {
      useManifest(agentEntry('general'), agentEntry('sales'));

      function TeamPicker({
        onAgentChange,
        selectedAgent,
      }: {
        onAgentChange: (agent: string) => void;
        selectedAgent: string;
      }) {
        return (
          <button type="button" onClick={() => onAgentChange('sales')}>
            Team of {selectedAgent}
          </button>
        );
      }

      renderChatView({ slots: { AgentPicker: { Component: TeamPicker } } });

      fireEvent.click(await screen.findByRole('button', { name: 'Team of general' }));

      await waitFor(() => expect(lastChatProps()).toMatchObject({ agent: 'sales' }));
    });

    it('passes composer slots to the chat, with each one’s client props', async () => {
      useManifest(reasoningAgent);

      const Item = ({ label }: { label?: string }) => <span>{label}</span>;
      const Mic = () => <span>Own mic</span>;

      renderChatView({
        slots: {
          afterAddMenu: [{ Component: Item, clientProps: { label: 'After add' } }],
          beforeModelPicker: [{ Component: Item, clientProps: { label: 'Before model' } }],
          composerMenuItems: [{ Component: Item, clientProps: { label: 'Add from Drive' } }],
          MicButton: { Component: Mic },
        },
      });

      await waitFor(() => expect(mocks.chat).toHaveBeenCalled());

      const props = lastChatProps() as {
        afterAddMenu?: ReactNode;
        beforeModelPicker?: ReactNode;
        composerMenuItems?: ReactNode;
        MicButton?: unknown;
      };

      render(
        <>
          {props.afterAddMenu}
          {props.beforeModelPicker}
          {props.composerMenuItems}
        </>,
      );

      expect(screen.getByText('After add')).toBeTruthy();
      expect(screen.getByText('Before model')).toBeTruthy();
      expect(screen.getByText('Add from Drive')).toBeTruthy();
      expect(props.MicButton).toBe(Mic);
    });

    it('gives a replacement model picker the models and the current pick', async () => {
      useManifest(reasoningAgent);

      function OwnModels({
        models = [],
        selectedModelId,
      }: {
        models?: readonly { id: string }[];
        selectedModelId: string;
      }) {
        return (
          <span>
            {models.length} models, {selectedModelId}
          </span>
        );
      }

      renderChatView({ slots: { ModelPicker: { Component: OwnModels } } });

      expect(await screen.findByText('3 models, openai/gpt-5')).toBeTruthy();
    });

    it('keeps a slot with client props mounted when a model is picked', async () => {
      useManifest(reasoningAgent);

      const unmounted = vi.fn();

      function OwnModels({
        label,
        onModelChange,
        selectedModelId,
      }: {
        label?: string;
        onModelChange: (id: string) => void;
        selectedModelId: string;
      }) {
        useEffect(() => unmounted, []);

        return (
          <button type="button" onClick={() => onModelChange('anthropic/opus')}>
            {label} {selectedModelId}
          </button>
        );
      }

      renderChatView({
        slots: { ModelPicker: { Component: OwnModels, clientProps: { label: 'Model:' } } },
      });

      fireEvent.click(await screen.findByRole('button', { name: 'Model: openai/gpt-5' }));

      expect(await screen.findByRole('button', { name: 'Model: anthropic/opus' })).toBeTruthy();
      expect(unmounted).not.toHaveBeenCalled();
    });
  });
});
