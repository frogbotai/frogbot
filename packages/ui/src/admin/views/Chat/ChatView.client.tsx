'use client';

import { getTranslation } from '@payloadcms/translations';
import {
  toast,
  useConfig,
  usePathname,
  usePreferences,
  useRouter,
  useRouteTransition,
  useStepNav,
  useTranslation,
} from '@payloadcms/ui';
import type { AgentReasoningOption, UIMessage } from 'frogbot';
import { formatAdminURL } from 'payload/shared';
import { type ComponentType, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import type { ChatDocument } from '../../../chat/adapter.js';
import { AgentSelector } from '../../../chat/agent-selector.js';
import type { ArtifactKinds } from '../../../chat/artifacts/types.js';
import type { ChatProps, MessageActionsSlotProps } from '../../../chat/chat.js';
import { Chat } from '../../../chat/chat.js';
import { CompactionPart } from '../../../chat/compaction-part.js';
import type { DataRenderer } from '../../../chat/data-part.js';
import { useChatExtensions } from '../../../chat/extensions.js';
import type { GreetingProps } from '../../../chat/greeting.js';
import { ModelSelector } from '../../../chat/model-selector.js';
import type { FileViewer } from '../../../chat/panel/file-viewers.js';
import { ChatProvider, useChatProvider } from '../../../chat/provider.js';
import { createRestChatAdapter } from '../../../chat/rest/adapter.js';
import { cookieFetch } from '../../../chat/rest/auth.js';
import type { ToolRenderer } from '../../../chat/tool-registry.js';
import { emitChatMutation, useChatDocument } from '../../../chat/use-chats.js';
import { SidePanelProvider } from '../../../components/side-panel-host.js';
import { shallowRouteState } from '../../utilities/shallowRoute.js';
import { ChatRecordPanel } from './ChatRecordPanel.client.js';
import { ChatWithPanelContext, recordFromAdminHref } from './panelContext.client.js';

const adapter = createRestChatAdapter({ fetch: cookieFetch() });
const chatPicksPreference = 'frogbot-chat-picks';
const DATA_RENDERERS: readonly DataRenderer[] = [{ kind: 'compaction', render: CompactionPart }];

function templateFaviconUrl(template: string | undefined) {
  if (template === undefined) return undefined;

  return (pageUrl: string) => {
    try {
      const host = new URL(pageUrl).hostname.replace(/^www\./, '');

      return host ? template.replaceAll('{host}', encodeURIComponent(host)) : undefined;
    } catch {
      return undefined;
    }
  };
}

type ChatPicks = {
  agent: string;
  model: string;
  reasoning?: Record<string, string>;
};

export type ChatViewSelection = {
  model: string;
  reasoning?: string;
};

export type ChatViewClientProps = {
  AssistantMessageActions?: ComponentType<MessageActionsSlotProps>;
  assistantMessageActionsProps?: object;
  ChatComponent?: ComponentType<ChatProps>;
  chatComponentProps?: object;
  GreetingComponent?: ComponentType<GreetingProps>;
  greetingProps?: object;
  UserMessageActions?: ComponentType<MessageActionsSlotProps>;
  userMessageActionsProps?: object;
  agent: string;
  chatId?: string | number;
  chatsSlug: string;
  documentPath: string;
  /** An `https` URL with `{host}` that link rows load a site's icon from, or none for letters. */
  faviconTemplate?: string;
  /** The component for each artifact kind the app's agents use, merged across agents. */
  artifactKinds?: ArtifactKinds;
  /** The app's viewers for files opened in the side panel, from `admin.components.chat.fileViewers`. */
  fileViewers?: readonly FileViewer[];
  initialChat?: ChatDocument;
  initialMessages: UIMessage[];
  icon?: ReactNode;
  initialSelection?: ChatViewSelection;
  logo?: ReactNode;
  toolRenderersByAgent?: Record<string, readonly ToolRenderer[]>;
  userName?: string;
};

export function ChatViewClient({
  AssistantMessageActions,
  assistantMessageActionsProps,
  ChatComponent,
  chatComponentProps,
  GreetingComponent,
  greetingProps,
  UserMessageActions,
  userMessageActionsProps,
  agent,
  chatId,
  chatsSlug,
  documentPath,
  faviconTemplate,
  artifactKinds,
  fileViewers,
  initialChat,
  initialMessages,
  initialSelection,
  icon,
  logo,
  toolRenderersByAgent = {},
  userName,
}: ChatViewClientProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { config, getEntityConfig } = useConfig();
  const { startRouteTransition } = useRouteTransition();
  const [selectedAgent, setSelectedAgent] = useState(agent);
  const [labelChatId, setLabelChatId] = useState(chatId);
  const [routeChatId, setRouteChatId] = useState(chatId);
  const [threadPath, setThreadPath] = useState<string>();
  const [viewedPathname, setViewedPathname] = useState(pathname);
  const [session, setSession] = useState(0);
  const faviconUrl = useMemo(() => templateFaviconUrl(faviconTemplate), [faviconTemplate]);
  const extensions = useChatExtensions();
  const chatAdapter = useMemo(
    () => (extensions.saveFile ? { ...adapter, saveFile: extensions.saveFile } : adapter),
    [extensions.saveFile],
  );

  if (routeChatId !== chatId) {
    setRouteChatId(chatId);
    setLabelChatId(chatId);
  }

  if (viewedPathname !== pathname) {
    setViewedPathname(pathname);

    if (viewedPathname === threadPath) {
      setThreadPath(undefined);
      setLabelChatId(undefined);
      setSession(session + 1);
    }
  }

  const chatPath = (id: string | number) => `${documentPath}/${encodeURIComponent(String(id))}`;
  const routedPath = chatId === undefined ? threadPath : chatPath(chatId);

  const staleThread =
    chatId === undefined &&
    pathname !== threadPath &&
    pathname !== `${documentPath}/create` &&
    pathname.startsWith(`${documentPath}/`);

  useEffect(() => {
    if (staleThread) void startRouteTransition(() => router.refresh());
  }, [router, staleThread, startRouteTransition]);

  const onChatIdChange = (nextChatId: string | number | undefined) => {
    setLabelChatId(nextChatId);

    if (nextChatId === undefined) return;

    const path = chatPath(nextChatId);

    if (path === routedPath) return;

    if (routedPath === undefined) {
      setThreadPath(path);

      window.history.replaceState(
        { [shallowRouteState]: true },
        '',
        `${path}${window.location.search}`,
      );

      return;
    }

    void startRouteTransition(() => router.push(path));
  };

  return (
    <div className="frogbot-chat-view">
      <ChatProvider
        adapter={chatAdapter}
        dataRenderers={DATA_RENDERERS}
        faviconUrl={faviconUrl}
        artifactKinds={artifactKinds}
        fileViewers={fileViewers}
        {...(extensions.mentionSources?.length
          ? { mentionSources: extensions.mentionSources }
          : {})}
        recordFromHref={(href) =>
          recordFromAdminHref({
            href,
            prefix: formatAdminURL({
              adminRoute: config.routes.admin,
              includeBasePath: true,
              path: '/collections/',
            }),
            known: (collectionSlug) => Boolean(getEntityConfig({ collectionSlug })),
          })
        }
        recordPanel={ChatRecordPanel}
        sourceHref={({ collection, id }) =>
          formatAdminURL({
            adminRoute: config.routes.admin,
            includeBasePath: true,
            path: `/collections/${collection}/${encodeURIComponent(String(id))}`,
          })
        }
        toolRenderers={toolRenderersByAgent[selectedAgent]}
      >
        <ChatStepNav
          chatId={labelChatId}
          chatsSlug={chatsSlug}
          documentPath={documentPath}
          initialChat={initialChat}
        />
        <ChatViewInner
          key={session}
          agent={agent}
          {...(chatId === undefined ? {} : { chatId })}
          {...(initialChat === undefined ? {} : { initialChat })}
          initialMessages={initialMessages}
          initialSelection={initialSelection}
          onChatIdChange={onChatIdChange}
          ChatComponent={ChatComponent}
          GreetingComponent={GreetingComponent}
          greetingProps={greetingProps}
          icon={icon}
          logo={logo}
          selectedAgent={selectedAgent}
          setSelectedAgent={setSelectedAgent}
          userName={userName}
          UserMessageActions={UserMessageActions}
          AssistantMessageActions={AssistantMessageActions}
          assistantMessageActionsProps={assistantMessageActionsProps}
          chatComponentProps={chatComponentProps}
          userMessageActionsProps={userMessageActionsProps}
        />
      </ChatProvider>
    </div>
  );
}

type ChatStepNavProps = {
  chatId: string | number | undefined;
  chatsSlug: string;
  documentPath: string;
  initialChat: ChatDocument | undefined;
};

function ChatStepNav({ chatId, chatsSlug, documentPath, initialChat }: ChatStepNavProps) {
  const { setStepNav } = useStepNav();
  const threadOpen = chatId !== undefined;

  useEffect(() => {
    if (!threadOpen) setStepNav([]);
  }, [setStepNav, threadOpen]);

  if (!threadOpen) return null;

  return (
    <ChatStepNavInner
      chatId={chatId}
      chatsSlug={chatsSlug}
      documentPath={documentPath}
      initialChat={initialChat}
    />
  );
}

function ChatStepNavInner({
  chatId,
  chatsSlug,
  documentPath,
  initialChat,
}: ChatStepNavProps & { chatId: string | number }) {
  const pathname = usePathname();
  const { i18n } = useTranslation();
  const { getEntityConfig } = useConfig();
  const { setStepNav, stepNav } = useStepNav();
  const chatsLabel = getTranslation(
    getEntityConfig({ collectionSlug: chatsSlug }).labels.plural,
    i18n,
  );

  const { chat } = useChatDocument({
    adapter,
    chatId,
    initialData: initialChat,
    revalidate: true,
  });

  const loaded = chat !== undefined;
  const title = chat?.title?.trim() || 'Untitled';

  const wanted = useMemo<{ label: string; url?: string }[]>(() => {
    const chats = { label: chatsLabel, url: documentPath };

    return loaded ? [chats, { label: title }] : [chats];
  }, [chatsLabel, documentPath, loaded, title]);

  const labelledPath = useRef<string | undefined>(undefined);

  useEffect(() => {
    const current = stepNav ?? [];
    const same =
      current.length === wanted.length &&
      wanted.every(
        (item, index) => current[index]?.label === item.label && current[index]?.url === item.url,
      );

    if (same && labelledPath.current === pathname) return;

    labelledPath.current = pathname;
    setStepNav(wanted);
  }, [pathname, setStepNav, stepNav, wanted]);

  return null;
}

function ChatViewInner({
  AssistantMessageActions,
  assistantMessageActionsProps,
  ChatComponent = Chat,
  chatComponentProps,
  GreetingComponent,
  greetingProps,
  UserMessageActions,
  userMessageActionsProps,
  chatId,
  agent: initialAgent,
  initialChat,
  initialMessages,
  initialSelection,
  icon,
  logo,
  onChatIdChange,
  selectedAgent,
  setSelectedAgent,
  userName,
}: Omit<
  ChatViewClientProps,
  | 'artifactKinds'
  | 'chatsSlug'
  | 'documentPath'
  | 'faviconTemplate'
  | 'fileViewers'
  | 'toolRenderersByAgent'
> & {
  onChatIdChange: (chatId: string | number | undefined) => void;
  selectedAgent: string;
  setSelectedAgent: (agent: string) => void;
}) {
  const provider = useChatProvider();
  const { getPreference, setPreference } = usePreferences();
  const manifest = provider?.manifest;
  const offered = manifest?.agents.find(({ slug }) => slug === selectedAgent);
  const entry = offered ?? manifest?.agents.find(({ slug }) => slug === manifest.defaultAgent);
  const activeAgent = entry?.slug ?? selectedAgent;
  const [selectedModel, setSelectedModel] = useState<string>();
  const [reasoningByModel, setReasoningByModel] = useState<Record<string, string>>({});
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);

  useEffect(() => {
    if (!manifest || offered) return;
    setSelectedAgent(manifest.defaultAgent);
  }, [manifest, offered, setSelectedAgent]);

  const manifestRef = useRef(manifest);

  useEffect(() => {
    manifestRef.current = manifest;
  }, [manifest]);

  const hasManifest = Boolean(manifest);

  useEffect(() => {
    if (!hasManifest) return;

    let current = true;

    void getPreference<unknown>(chatPicksPreference).then((value) => {
      const loaded = manifestRef.current;

      if (!current || !loaded) return;

      const preference = readChatPicks(value);
      const preferredAgent = loaded.agents.find(({ slug }) => slug === preference.agent);
      const nextAgent =
        chatId === undefined ? (preferredAgent?.slug ?? loaded.defaultAgent) : initialAgent;

      const nextEntry = loaded.agents.find(({ slug }) => slug === nextAgent);
      const offers = (model: string | undefined) =>
        nextEntry?.models.some((option) => option === model) ?? false;

      const chatSelection =
        chatId !== undefined && offers(initialSelection?.model) ? initialSelection : undefined;

      setSelectedAgent(nextAgent);

      setSelectedModel(
        chatSelection?.model ?? (offers(preference.model) ? preference.model : undefined),
      );

      setReasoningByModel(
        chatSelection
          ? rememberReasoning(preference.reasoning, chatSelection.model, chatSelection.reasoning)
          : preference.reasoning,
      );

      setPreferencesLoaded(true);
    });

    return () => {
      current = false;
    };
  }, [chatId, getPreference, hasManifest, initialAgent, initialSelection, setSelectedAgent]);

  const models: readonly string[] | undefined = entry?.models;
  const names: Partial<Record<string, string>> | undefined = entry?.names;
  const reasoning: Partial<Record<string, AgentReasoningOption[]>> | undefined = entry?.reasoning;
  const activeModel = models?.find((model) => model === selectedModel) ?? entry?.defaultModel;
  const reasoningOptions = activeModel ? reasoning?.[activeModel] : undefined;
  const rememberedReasoning = activeModel ? reasoningByModel[activeModel] : undefined;

  const activeReasoning = reasoningOptions?.some(({ key }) => key === rememberedReasoning)
    ? rememberedReasoning
    : undefined;

  const savePicks = (picks: ChatPicks) => {
    void setPreference<ChatPicks>(chatPicksPreference, picks);
  };

  const changeAgent = async (nextAgent: string) => {
    const nextEntry = manifest?.agents.find(({ slug }) => slug === nextAgent);
    if (!nextEntry) return;
    if (chatId !== undefined) {
      if (!adapter.updateChatAgent) return;

      try {
        await adapter.updateChatAgent(chatId, nextAgent);
      } catch {
        return;
      }

      emitChatMutation();
    }

    setSelectedAgent(nextAgent);
    setSelectedModel(undefined);
    savePicks({ agent: nextAgent, model: nextEntry.defaultModel, reasoning: reasoningByModel });
  };

  if (!entry || !activeModel || !preferencesLoaded) return null;

  const changeModel = (id: string) => {
    const nextModel = entry.models.find((model) => model === id);

    if (!nextModel) return;

    setSelectedModel(nextModel);
    savePicks({ agent: activeAgent, model: nextModel, reasoning: reasoningByModel });
  };

  const changeReasoning = (key: string | undefined) => {
    const nextReasoning = rememberReasoning(reasoningByModel, activeModel, key);

    setReasoningByModel(nextReasoning);
    savePicks({ agent: activeAgent, model: activeModel, reasoning: nextReasoning });
  };

  const controls = (
    <>
      {manifest && manifest.agents.length > 1 ? (
        <AgentSelector
          selectedAgent={activeAgent}
          onAgentChange={(nextAgent) => {
            void changeAgent(nextAgent);
          }}
        />
      ) : null}
      {entry.models.length > 1 || reasoningOptions?.length ? (
        <ModelSelector
          models={entry.models.map((id: string) => {
            const separator = id.indexOf('/');

            return {
              id,
              name: names?.[id] ?? (separator === -1 ? id : id.slice(separator + 1)),
              provider: separator === -1 ? undefined : id.slice(0, separator),
              reasoning: reasoning?.[id],
            };
          })}
          notices={entry.notices}
          selectedModelId={activeModel}
          selectedReasoning={activeReasoning}
          onModelChange={changeModel}
          onReasoningChange={changeReasoning}
        />
      ) : null}
    </>
  );

  const UserActions = UserMessageActions
    ? (props: MessageActionsSlotProps) => (
        <UserMessageActions {...userMessageActionsProps} {...props} />
      )
    : undefined;

  const AssistantActions = AssistantMessageActions
    ? (props: MessageActionsSlotProps) => (
        <AssistantMessageActions {...assistantMessageActionsProps} {...props} />
      )
    : undefined;

  const ChatGreeting = GreetingComponent
    ? (props: GreetingProps) => <GreetingComponent {...greetingProps} {...props} />
    : undefined;

  return (
    <SidePanelProvider key={chatId ?? 'new'}>
      <ChatWithPanelContext
        ChatComponent={ChatComponent}
        {...chatComponentProps}
        agent={activeAgent}
        model={activeModel}
        reasoning={activeReasoning}
        {...(chatId === undefined ? {} : { chatId })}
        {...(ChatGreeting ? { greeting: ChatGreeting } : {})}
        {...(initialChat === undefined ? {} : { initialChat })}
        initialMessages={initialMessages}
        icon={icon}
        logo={logo}
        errorContent={false}
        onError={(error) => toast.error(error.message)}
        onChatIdChange={onChatIdChange}
        composerStartSlot={controls}
        userMessageActions={UserActions}
        userName={userName}
        assistantMessageActions={AssistantActions}
      />
    </SidePanelProvider>
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readChatPicks(value: unknown) {
  const picks = isRecord(value) ? value : {};

  const reasoning = isRecord(picks.reasoning)
    ? Object.entries(picks.reasoning).filter(
        (level): level is [string, string] => typeof level[1] === 'string',
      )
    : [];

  return {
    agent: typeof picks.agent === 'string' ? picks.agent : undefined,
    model: typeof picks.model === 'string' ? picks.model : undefined,
    reasoning: Object.fromEntries(reasoning),
  };
}

function rememberReasoning(
  levels: Record<string, string>,
  model: string,
  key: string | undefined,
): Record<string, string> {
  const { [model]: _previous, ...rest } = levels;

  return key === undefined ? rest : { ...rest, [model]: key };
}
