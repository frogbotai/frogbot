'use client';

import { useChat } from '@ai-sdk/react';
import type {
  AgentManifestEntry,
  ChatDetail,
  ChatManifest,
  TurnErrorCode,
  TurnState,
} from '@frogbotai/protocol';
import {
  generateId,
  getToolName,
  isToolUIPart,
  lastAssistantMessageIsCompleteWithApprovalResponses,
  lastAssistantMessageIsCompleteWithToolCalls,
  type UIMessage,
} from 'ai';
import {
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useControlledState } from '../hooks/use-controlled-state.js';
import {
  ChatAdapterError,
  type ChatDocument,
  type ChatId,
  type ChatMessages,
  type ChatPlatformAdapter,
} from './adapter.js';
import { useArtifacts } from './artifacts/context.js';
import type { ComposerAttachment, ComposerModelInput } from './attachments.js';
import { deriveChatTitle } from './chat-history.js';
import { ChatMessage } from './chat-message.js';
import { ChatShell } from './chat-shell.js';
import { ChatStatus } from './chat-status.js';
import { todoList } from './chat-todos.js';
import { Composer, type ComposerAttachInput, type ComposerHandle } from './composer/composer.js';
import type { ComposerCommand, ComposerSubmission } from './composer/context.js';
import { composerParts, type ComposerPrompt } from './composer/prompt.js';
import { ChannelConversationNotice } from './composer-notice.js';
import type { ChatContextPart } from './context-parts.js';
import { Greeting, type GreetingProps } from './greeting.js';
import {
  CUT_OFF_REPLY_ERROR,
  endsWithAnswer,
  interruptCalls,
  watchStreamEnd,
} from './interrupted.js';
import { useLiveToolOutput } from './live-tool-output.js';
import { MessageList, type MessageListProps } from './message-list.js';
import { ChatDetailContext, type ChatDetailState } from './message-parts.js';
import { ChatPanel } from './panel/chat-panel.js';
import { usePanelContextParts } from './panel/entries.js';
import { useToolViews } from './panel/tool-views.js';
import { hasOwnRow } from './part-runs.js';
import { useChatProvider } from './provider.js';
import { QueuedMessages } from './queued-messages.js';
import { PinnedTodos, TodoViewContext, useTodoViews } from './todo-list.js';
import { TodoCardsContext, useTodoCards } from './todo-tool-render.js';
import { type ToolActions, ToolActionsContext } from './tool-actions.js';
import { ToolPartCard } from './tool-part.js';
import type { ToolPartValue, ToolRenderer } from './tool-registry.js';
import { toChatError, turnErrorCode } from './turn-error.js';
import { useChatDetail } from './use-chat-detail.js';
import { useChatMessages } from './use-chat-messages.js';
import { emitChatMutation, useChatDocument, useChats } from './use-chats.js';
import { useMessageReadAloud } from './use-read-aloud.js';
import { NEW_CHAT_KEY, useSendQueue } from './use-send-queue.js';
import { useTurnClock } from './use-turn-clock.js';
import { isConnectionError, useTurnReconnect } from './use-turn-reconnect.js';
import { useWaitingCalls, WAITING_SELECTOR, WaitingDecisionsContext } from './waiting-decisions.js';

const TURN_SYNC_ATTEMPTS = 120;
const TURN_SYNC_INTERVAL = 1_000;
const SILENT_TURN_ERRORS = new Set<TurnErrorCode>([
  'turn.already-settled',
  'turn.not-awaiting',
  'turn.channel-chat',
]);

type ChatActions = {
  rename?: (title: string) => Promise<void>;
  delete?: () => Promise<void>;
};

export type ChatSidebarContext = {
  chats: ChatDocument[];
  activeChatId: string | number | undefined;
  selectChat: (chatId: string | number) => void;
  actions: (chat: ChatDocument) => ChatActions;
};

export type MessageActionsSlotProps = {
  defaultActions: ReactNode;
  message: UIMessage;
  pending: boolean;
};

export type ChatProps = {
  agent: string;
  model?: string;
  reasoning?: string;
  initialMessages?: UIMessage[];
  /** The summaries of `initialMessages`' folded runs, by run key. */
  initialSummaries?: Record<string, string>;
  /**
   * How much of a turn's work the chat shows: `verbose` every step, `normal` each run folded into
   * one line, `focus` only the answer. Wins over `<ChatProvider detail>` and the agent's
   * `chat.detail`, but not over the level the person saved on their account page; `normal` when
   * none is set.
   */
  detail?: ChatDetail;
  initialChat?: ChatDocument;
  chatId?: string | number;
  defaultChatId?: string | number;
  onChatIdChange?: (chatId: string | number | undefined) => void;
  throttle?: number;
  emptyContent?: ReactNode;
  disabledContent?: ReactNode;
  greeting?: ComponentType<GreetingProps> | false;
  logo?: ReactNode;
  /** The logo that pulses below the thread while the agent works, when the agent has no avatar. */
  icon?: ReactNode;
  userName?: string;
  loadingContent?: ReactNode;
  /** Shown above the thread, such as an agent picker and the chat's title. */
  chatTitle?: ReactNode;
  /** Replaces the composer's + button and its menu; reads the composer with `useComposer`. */
  AddMenu?: ComponentType<{ children?: ReactNode }>;
  /** Items in the + menu after "Add files or photos" and "Slash commands", such as `ComposerMenuItem`s. */
  composerMenuItems?: ReactNode;
  /** Composer controls after the + button. */
  afterAddMenu?: ReactNode;
  /** Composer controls on the right, before the model picker. */
  beforeModelPicker?: ReactNode;
  /** The model picker, such as a `ModelSelector`. */
  modelPicker?: ReactNode;
  /** Replaces the microphone button; reads the composer with `useComposer`. */
  MicButton?: ComponentType;
  /** Replaces the send, stop and queue buttons; reads the composer with `useComposer`. */
  SendButton?: ComponentType;
  dockSlot?: ReactNode;
  dockBlocking?: boolean;
  onBeforeSubmit?: (prompt: ComposerSubmission) => boolean | Promise<boolean>;
  placeholder?: string;
  fallbackTitle?: string;
  errorContent?: ((error: Error) => ReactNode) | false;
  onError?: (error: Error) => void;
  abortedContent?: ReactNode;
  warningContent?: ReactNode;
  renderSidebar?: (context: ChatSidebarContext) => ReactNode;
  renderMessage?: MessageListProps['renderMessage'];
  userMessageActions?: ComponentType<MessageActionsSlotProps> | false;
  assistantMessageActions?: ComponentType<MessageActionsSlotProps> | false;
  /**
   * Parts sent with every message, out of sight: the composer shows no chip for them. Defaults to
   * what the side panel shows (`usePanelContextParts`), with any text the person selected in it;
   * pass `[]` to send nothing.
   */
  contextParts?: readonly ChatContextPart[];
  /** What the side panel shows while an entry is open; `ChatPanel` by default. */
  panel?: ReactNode;
  /** Replaces the composer and makes the chat read-only, for a chat that can't take new turns. */
  readonlyNotice?: ReactNode;
};

function isSilentTurnError(error: Error) {
  const code = turnErrorCode(error);

  return code !== undefined && SILENT_TURN_ERRORS.has(code);
}

function displayModelName({ entry, model }: { entry: AgentManifestEntry; model: string }) {
  const names: Partial<Record<string, string>> | undefined = entry.names;

  return names?.[model] ?? model.slice(model.indexOf('/') + 1);
}

export function Chat(props: ChatProps) {
  const provider = useChatProvider();
  if (!provider) throw new Error('Chat requires ChatProvider');
  if (provider.loading) return props.loadingContent;
  if (provider.error) return props.errorContent ? props.errorContent(provider.error) : null;
  if (!provider.manifest) return props.disabledContent;

  const entry = provider.manifest.agents.find(({ slug }) => slug === props.agent);
  const model = entry?.models.find((id) => id === props.model) ?? entry?.defaultModel;

  return (
    <ChatInner
      {...props}
      modelInputs={entry && model ? entry.inputs?.[model] : undefined}
      modelName={entry && model ? displayModelName({ entry, model }) : undefined}
      chatIdControlled={Object.prototype.hasOwnProperty.call(props, 'chatId')}
      adapter={provider.adapter}
      agents={provider.manifest.agents}
      speak={provider.manifest.speak ? provider.adapter.speak : undefined}
      providerDetail={provider.detail}
      savedDetail={provider.manifest.detail}
      toolRenderers={provider.toolRenderers}
      commands={provider.commands}
    />
  );
}

type ChatInnerProps = ChatProps & {
  adapter: ChatPlatformAdapter;
  agents: ChatManifest['agents'];
  chatIdControlled: boolean;
  commands?: readonly ComposerCommand[];
  modelInputs?: ComposerModelInput[];
  modelName?: string;
  providerDetail?: ChatDetail;
  savedDetail?: ChatDetail;
  speak?: ChatPlatformAdapter['speak'];
  toolRenderers: readonly ToolRenderer[];
};

function ChatInner({
  abortedContent,
  adapter,
  agent,
  agents,
  commands: providerCommands,
  AddMenu,
  afterAddMenu,
  beforeModelPicker,
  chatTitle,
  composerMenuItems,
  MicButton,
  modelPicker,
  SendButton,
  contextParts: contextPartsProp,
  defaultChatId,
  detail: detailProp,
  dockBlocking = false,
  dockSlot,
  emptyContent,
  errorContent,
  fallbackTitle = 'Untitled',
  greeting: GreetingComponent = Greeting,
  icon,
  initialChat,
  initialMessages,
  initialSummaries,
  logo,
  assistantMessageActions: AssistantMessageActions,
  model,
  modelInputs,
  modelName,
  onBeforeSubmit,
  onChatIdChange,
  onError,
  panel,
  placeholder,
  readonlyNotice,
  reasoning,
  renderMessage,
  renderSidebar,
  chatId: controlledChatId,
  chatIdControlled,
  providerDetail,
  savedDetail,
  speak,
  throttle,
  toolRenderers,
  userName,
  warningContent,
  userMessageActions: UserMessageActions,
}: ChatInnerProps) {
  const [activeChatId, setActiveChatId] = useControlledState<string | number | undefined>({
    controlled: chatIdControlled,
    defaultValue: defaultChatId,
    onChange: onChatIdChange,
    value: controlledChatId,
  });

  const newChatKey = `${NEW_CHAT_KEY}${agent}`;
  const [runtimeChatId, setRuntimeChatId] = useState(
    activeChatId === undefined ? newChatKey : String(activeChatId),
  );

  const chatKey = activeChatId === undefined ? runtimeChatId : String(activeChatId);
  const todoView = useTodoViews(chatKey);

  const createdChatId = useRef<ChatId | undefined>(undefined);
  const reportedChatId = useRef<string | undefined>(undefined);
  const previousAgent = useRef(agent);
  const renderedAt = useRef(new Map<string, string>());
  const composerRef = useRef<HTMLDivElement>(null);
  const history = useChatMessages({ adapter, chatId: activeChatId });
  const artifactStore = useArtifacts()?.store;
  const chats = useChats({ adapter, agent });
  const activeChat = useChatDocument({
    adapter,
    chatId: activeChatId,
    initialData: initialChat,
  });

  const channel = activeChat.chat?.channel || undefined;
  const channelLabel = channel && (activeChat.chat?.channelLabel || channel);
  const isReadonly = channelLabel !== undefined || readonlyNotice !== undefined;
  const [aborted, setAborted] = useState(false);
  const [cutOff, setCutOff] = useState<Error>();
  const panelContextParts = usePanelContextParts();
  const contextParts = contextPartsProp ?? panelContextParts;

  const [actionError, setActionError] = useState<Error>();
  const [branching, setBranching] = useState(false);
  const [editingMessageId, setEditingMessageId] = useState<string>();
  const [queued, setQueued] = useState<UIMessage[]>([]);
  const [filled, setFilled] = useState(false);
  const loadedSummaries = useMemo(
    () => ({ ...initialSummaries, ...history.summaries }),
    [history.summaries, initialSummaries],
  );

  const stopped = useRef(false);
  const turnId = useRef<string | undefined>(undefined);
  const composerHandle = useRef<ComposerHandle>(null);
  const queuedRequest = useRef(false);
  const toolOutputAdded = useRef(false);
  const connectionLost = useRef(false);
  const turnSync = useRef<AbortController | undefined>(undefined);
  const noReply = useRef<(() => void) | undefined>(undefined);
  const liveOutput = useLiveToolOutput();
  const detail = useChatDetail({
    saved: savedDetail,
    detail: detailProp,
    providerDetail,
    agentDefault: agents.find(({ slug }) => slug === agent)?.detail,
    loaded: loadedSummaries,
  });

  const request = useRef({ chatId: activeChatId, model, reasoning });
  request.current = { chatId: activeChatId, model, reasoning };
  const streamEnd = useMemo(
    () =>
      watchStreamEnd(
        adapter.createTransport({
          agent,
          request: () => request.current,
          onChatId: (nextChatId) => {
            createdChatId.current = nextChatId;
            emitChatMutation();
          },
          onTurnId: (id) => {
            turnId.current = id;
          },
          onNoReply: () => noReply.current?.(),
        }),
      ),
    [adapter, agent],
  );

  const toolViews = useToolViews();

  const queue = useSendQueue({
    chatKey,
    composer: composerHandle,
    send: async (prompt, attachments) => {
      await artifactStore?.flushAll();
      await submit(prompt, attachments);
    },
    steer: steerMessage,
    onError: reportComposerError,
  });

  const chat = useChat({
    id: runtimeChatId,
    messages: initialMessages,
    transport: streamEnd.transport,
    resume: true,
    experimental_throttle: throttle,
    sendAutomaticallyWhen: ({ messages }) => {
      if (
        !toolOutputAdded.current ||
        !(
          lastAssistantMessageIsCompleteWithToolCalls({ messages }) ||
          lastAssistantMessageIsCompleteWithApprovalResponses({ messages })
        )
      ) {
        return false;
      }

      toolOutputAdded.current = false;

      return true;
    },
    onToolCall: async ({ toolCall }) => {
      toolViews?.markStreamed(toolCall.toolCallId);

      if (!adapter.executeClientTool) return;

      const output = await adapter.executeClientTool(toolCall.toolName, toolCall.input);

      await addToolOutput({
        tool: toolCall.toolName,
        toolCallId: toolCall.toolCallId,
        output,
      });
    },
    onData: (part) => {
      detail.receive(part);
      liveOutput.receive(part);

      if (part.type === 'data-turn') turnId.current = (part.data as { turnId: string }).turnId;

      if (part.type === 'data-queued') queueMessage((part.data as { messageId: string }).messageId);

      if (part.type === 'data-steered') {
        const { messageId } = part.data as { messageId: string };

        queue.drop((entry) => entry.id === messageId);
      }
    },
    onFinish: ({ isAbort, isError, message }) => {
      if (isAbort || isError) artifactStore?.endStreams();

      const stoppedByPerson = isAbort && stopped.current;
      const end = streamEnd.end();
      const closedEarly = !isAbort && !isError && end === 'open' && !queuedRequest.current;
      const dropped = connectionLost.current;

      connectionLost.current = false;

      if ((closedEarly || dropped) && canReconnect()) {
        if (dropped) chat.clearError();
        if (flushChatId()) window.setTimeout(emitChatMutation, 2_500);

        reconnect.start();

        return;
      }

      reconnect.end();
      endTurn(isError || closedEarly || (isAbort && !stoppedByPerson));
      setCutOff(closedEarly ? new Error(CUT_OFF_REPLY_ERROR) : undefined);

      if ((isAbort || isError || closedEarly || end === 'abort') && message.role === 'assistant') {
        interruptMessage(message.id);
      }

      if (flushChatId()) window.setTimeout(emitChatMutation, 2_500);

      if (queuedRequest.current) {
        queuedRequest.current = false;

        return;
      }

      if (queued.length > 0) void syncTurn();
    },
    onError: (error) => {
      if (isConnectionError(error) && canReconnect()) {
        connectionLost.current = true;

        return;
      }

      reconnect.end();
      endTurn(true);
      flushChatId();

      const code = turnErrorCode(error);

      if (code) void recoverTurn(code);

      if (!isSilentTurnError(error)) onError?.(toChatError(error));
    },
  });

  const reconnect = useTurnReconnect(runtimeChatId, {
    loadState: async () => {
      const chatId = request.current.chatId;

      return chatId === undefined || !adapter.loadTurnState
        ? 'idle'
        : adapter.loadTurnState(agent, chatId);
    },
    resume: chat.resumeStream,
    onSettled: settleLostReply,
  });

  noReply.current = () => {
    if (history.loading || reconnect.isActive()) return;

    const failed = chat.status === 'error';

    void reloadMessages().then(
      () => {
        if (failed) chat.clearError();
      },
      (error: unknown) => failAction(error, 'Failed to reload chat'),
    );
  };

  async function addToolOutput(options: Parameters<ToolActions['addToolOutput']>[0]) {
    toolOutputAdded.current = true;

    await chat.addToolOutput(options);
  }

  function queueMessage(messageId: string) {
    queuedRequest.current = true;

    chat.setMessages((messages) => {
      const message = messages.find(({ id }) => id === messageId);

      if (message) setQueued((current) => [...current, message]);

      return messages.filter(({ id }) => id !== messageId);
    });
  }

  function canReconnect() {
    const chatId = createdChatId.current ?? request.current.chatId;

    return (
      chatId !== undefined &&
      adapter.loadTurnState !== undefined &&
      (turnId.current !== undefined || reconnect.isActive())
    );
  }

  async function settleLostReply(state: TurnState | undefined) {
    let messages = chat.messages;

    if (state !== undefined) {
      try {
        ({ messages } = await reloadMessages());
      } catch (error) {
        failAction(error, 'Failed to reload chat');
      }
    }

    const last = messages.at(-1);
    const cut = state !== 'awaiting' && !(last && endsWithAnswer(last));

    chat.clearError();
    endTurn(cut);
    setCutOff(cut ? new Error(CUT_OFF_REPLY_ERROR) : undefined);

    if (cut && last?.role === 'assistant') interruptMessage(last.id);
  }

  function interruptMessage(messageId: string) {
    chat.setMessages((messages) =>
      messages.map((candidate) =>
        candidate.id === messageId
          ? { ...candidate, parts: interruptCalls(candidate.parts) }
          : candidate,
      ),
    );
  }

  function endTurn(paused: boolean) {
    stopped.current = false;
    turnId.current = undefined;
    liveOutput.clear();
    queue.drop((entry) => entry.steering);

    if (paused) queue.pause();
  }

  function reportComposerError(
    error: Error,
    source: 'command' | 'dictation' | 'message' | 'steer',
  ) {
    if (source === 'message') failAction(error, 'Message failed');
    else if (source === 'dictation') failAction(error, 'Dictation failed');
    else if (source === 'steer') failAction(error, 'Failed to steer');
    else failAction(new Error(`Command failed: ${error.message}`), 'Command failed');
  }

  function userMessage(
    id: string,
    prompt: ComposerPrompt,
    attachments: ComposerAttachment[],
  ): UIMessage {
    return {
      id,
      role: 'user',
      parts: [...composerParts(prompt, attachments), ...contextParts] as UIMessage['parts'],
    };
  }

  async function steerMessage(
    id: string,
    prompt: ComposerPrompt,
    attachments: ComposerAttachment[],
  ) {
    const chatId = createdChatId.current ?? request.current.chatId;

    if (!adapter.steerMessage || chatId === undefined) return false;

    const message = userMessage(id, prompt, attachments);

    const metadata = await adapter.buildMetadata?.(message);

    await adapter.steerMessage(chatId, { ...message, metadata });

    return true;
  }

  function failAction(error: unknown, fallback: string) {
    const actionError = toChatError(error instanceof Error ? error : new Error(fallback));

    setActionError(actionError);
    onError?.(actionError);
  }

  async function compactChat() {
    const chatId = request.current.chatId;

    if (chatId === undefined || !adapter.compactChat) return;

    const id = `compaction-${generateId()}`;

    chat.setMessages([
      ...chat.messages,
      {
        id,
        role: 'assistant',
        parts: [{ type: 'data-compaction', id, data: { status: 'running', reason: 'manual' } }],
      },
    ]);

    try {
      await adapter.compactChat(chatId);
    } finally {
      await reloadMessages();
    }
  }

  async function reloadMessages() {
    const chatId = request.current.chatId;
    const next: ChatMessages =
      chatId === undefined ? { messages: [], queued: [] } : await adapter.loadMessages(chatId);

    toolOutputAdded.current = false;
    chat.setMessages(next.messages);
    setQueued(next.queued);

    return next;
  }

  async function recoverTurn(code?: TurnErrorCode) {
    activeChat.refresh();

    try {
      await reloadMessages();
    } catch (error) {
      failAction(error, 'Failed to reload chat');

      return;
    }

    if (code && SILENT_TURN_ERRORS.has(code)) chat.clearError();
  }

  async function syncTurn() {
    const chatId = request.current.chatId;

    if (chatId === undefined) return;

    turnSync.current?.abort();

    const controller = new AbortController();

    turnSync.current = controller;

    try {
      if (!adapter.loadTurnState) {
        await reloadMessages();

        return;
      }

      for (let attempt = 0; attempt < TURN_SYNC_ATTEMPTS; attempt++) {
        if (attempt > 0) {
          await new Promise((resolve) => window.setTimeout(resolve, TURN_SYNC_INTERVAL));
        }

        if (controller.signal.aborted) return;

        const state = await adapter.loadTurnState(agent, chatId);

        if (state === 'running' || controller.signal.aborted) continue;

        const next = await reloadMessages();

        if (state === 'awaiting' || next.queued.length === 0) return;
      }
    } catch (error) {
      if (!controller.signal.aborted) failAction(error, 'Failed to reload chat');
    }
  }

  function applyToolPart(part: ToolPartValue) {
    const replace = (candidate: UIMessage['parts'][number]) =>
      isToolUIPart(candidate) && candidate.toolCallId === part.toolCallId
        ? (part as UIMessage['parts'][number])
        : candidate;

    chat.setMessages((messages) =>
      messages.map((message) => ({ ...message, parts: message.parts.map(replace) })),
    );
  }

  function flushChatId() {
    if (createdChatId.current === undefined) return false;

    const created = String(createdChatId.current);

    queue.moveNewChat(created);
    reportedChatId.current = created;
    todoView.move(newChatKey, created);
    setActiveChatId(createdChatId.current);
    createdChatId.current = undefined;
    chats.refresh();

    return true;
  }

  const clearConversation = () => {
    queue.leaveChat();
    createdChatId.current = undefined;
    reportedChatId.current = undefined;
    setEditingMessageId(undefined);
    setQueued([]);
    setRuntimeChatId(newChatKey);
    todoView.forget(newChatKey);
    chat.setMessages([]);
  };

  const latest = useRef({ clearConversation, leaveChat: queue.leaveChat, setActiveChatId });
  latest.current = { clearConversation, leaveChat: queue.leaveChat, setActiveChatId };
  const { setMessages } = chat;

  useEffect(
    () => () => {
      toolOutputAdded.current = false;
      turnSync.current?.abort();
    },
    [runtimeChatId],
  );

  useEffect(() => {
    const node = composerRef.current;
    const main = node?.parentElement;
    if (!node || !main) return;
    const observer = new ResizeObserver(() => {
      main.style.setProperty('--fb-composer-height', `${node.offsetHeight}px`);
    });

    observer.observe(node);

    return () => {
      observer.disconnect();
      main.style.removeProperty('--fb-composer-height');
    };
  }, []);

  useEffect(() => {
    if (
      !history.loading &&
      history.loadedChatId !== undefined &&
      String(history.loadedChatId) === String(activeChatId) &&
      String(history.loadedChatId) !== reportedChatId.current
    ) {
      setMessages(history.messages);
      setQueued(history.queued);
    }
  }, [
    activeChatId,
    history.loadedChatId,
    history.loading,
    history.messages,
    history.queued,
    setMessages,
  ]);

  useEffect(() => {
    if (!chatIdControlled) return;
    if (controlledChatId === undefined) {
      latest.current.clearConversation();

      return;
    }

    if (String(controlledChatId) === reportedChatId.current) {
      reportedChatId.current = undefined;

      return;
    }

    if (String(controlledChatId) !== runtimeChatId) {
      latest.current.leaveChat();
      setRuntimeChatId(String(controlledChatId));
    }
  }, [chatIdControlled, controlledChatId, runtimeChatId]);

  useEffect(() => {
    if (previousAgent.current === agent) return;
    previousAgent.current = agent;
    if (activeChatId !== undefined) return;
    latest.current.clearConversation();
    latest.current.setActiveChatId(undefined);
  }, [activeChatId, agent]);

  const selectChat = (nextChatId: string | number) => {
    queue.leaveChat();
    setAborted(false);
    setCutOff(undefined);
    setEditingMessageId(undefined);
    setQueued([]);
    reportedChatId.current = undefined;
    setRuntimeChatId(String(nextChatId));
    setActiveChatId(nextChatId);
  };

  const mutate = (chatDocument: ChatDocument): ChatActions => ({
    rename: adapter.renameChat
      ? async (title) => {
          await adapter.renameChat?.(chatDocument.id, title);
          emitChatMutation();
          chats.refresh();
        }
      : undefined,
    delete: adapter.deleteChat
      ? async () => {
          await adapter.deleteChat?.(chatDocument.id);
          emitChatMutation();

          if (String(activeChatId) === String(chatDocument.id)) {
            clearConversation();
            setActiveChatId(undefined);
          }

          chats.refresh();
        }
      : undefined,
  });

  const submit = async (prompt: ComposerPrompt, attachments: ComposerAttachment[]) => {
    setAborted(false);
    setCutOff(undefined);

    const message = userMessage('', prompt, attachments);

    const metadata = await adapter.buildMetadata?.(message);

    try {
      await chat.sendMessage({ parts: message.parts, metadata });
    } catch (error) {
      onError?.(toChatError(error instanceof Error ? error : new Error(String(error))));
    }
  };

  const stop = () => {
    const chatId = createdChatId.current ?? request.current.chatId;
    const running = turnId.current;

    if (running && chatId !== undefined && adapter.stopTurn) {
      adapter.stopTurn(agent, chatId, running).catch((error: unknown) => {
        failAction(error, 'Failed to stop');
      });
    }

    const streaming = chat.status === 'submitted' || chat.status === 'streaming';

    setAborted(true);
    stopped.current = true;
    queue.pause();
    reconnect.end();

    if (!streaming) {
      endTurn(true);
      if (lastMessage?.role === 'assistant') interruptMessage(lastMessage.id);
    }

    void chat.stop();
  };

  const editMessage = async (message: UIMessage, prompt: ComposerPrompt) => {
    const parts = [
      ...message.parts.filter((part) => part.type !== 'text' && part.type !== 'data-mention'),
      ...composerParts(prompt, []),
    ] as UIMessage['parts'];

    const revisedMessage = { ...message, parts };
    const metadata = (await adapter.buildMetadata?.(revisedMessage)) ?? message.metadata;
    await chat.sendMessage({ messageId: message.id, parts, metadata });
    setEditingMessageId(undefined);
  };

  const branchMessage = async (message: UIMessage) => {
    if (activeChatId === undefined || !adapter.branchChat) return;
    setActionError(undefined);
    setBranching(true);
    try {
      const nextChatId = await adapter.branchChat(activeChatId, message.id);
      emitChatMutation();
      chats.refresh();
      selectChat(nextChatId);
    } catch (error) {
      failAction(error, 'Failed to branch chat');
    } finally {
      setBranching(false);
    }
  };

  const turnError = chat.error && !isSilentTurnError(chat.error) ? chat.error : undefined;
  const error =
    actionError ??
    history.error ??
    activeChat.error ??
    chats.error ??
    (turnError && toChatError(turnError)) ??
    cutOff;

  const pending =
    chat.status === 'submitted' || chat.status === 'streaming' || reconnect.reconnecting;

  const lastMessage = chat.messages.at(-1);
  const readAloud = useMessageReadAloud({
    speak,
    messages: chat.messages,
    chatKey,
    editingId: editingMessageId,
    pending,
  });

  const agentEntry = agents.find(({ slug }) => slug === agent);
  const hidden = aborted || chat.status === 'error';
  const waiting = useWaitingCalls({
    message: lastMessage,
    pending,
    hidden,
    toolRenderers,
    composerTools: agentEntry?.composerTools,
  });

  const clock = useTurnClock({
    messages: chat.messages,
    pending,
    waiting: waiting.count > 0 && !hidden,
  });

  const docked = waiting.dockedParts.length > 0;
  const answering = docked || waiting.decisions.inline.size > 0;

  const busy = pending || queue.running || isReadonly || dockBlocking || answering;
  const compactCommand: ComposerCommand | undefined =
    adapter.compactChat && activeChatId !== undefined
      ? {
          id: 'compact',
          title: 'Compact',
          description: 'Summarize older messages to make room',
          disabled: pending || queue.running || isReadonly || answering,
          execute: compactChat,
        }
      : undefined;

  const commands = compactCommand
    ? [...(providerCommands ?? []), compactCommand]
    : providerCommands;

  const drainBlocked = busy || chat.status !== 'ready' || waiting.count > 0;

  useEffect(() => {
    if (!drainBlocked && !toolOutputAdded.current) queue.runNext();
  });

  const settleCall = async (settled: Promise<{ part: ToolPartValue }>, failure: string) => {
    try {
      const { part } = await settled;

      if (waiting.count > 1) await reloadMessages();
      else applyToolPart(part);

      if (queued.length > 0) void syncTurn();
    } catch (error) {
      if (error instanceof ChatAdapterError && error.code === 'conflict') {
        await recoverTurn();

        return;
      }

      failAction(error, failure);
    }
  };

  const dismissPendingToolCall = async (toolCallId: string) => {
    const chatId = request.current.chatId;

    if (chatId === undefined || !adapter.dismissToolCall) return;

    setActionError(undefined);

    await settleCall(adapter.dismissToolCall(agent, chatId, toolCallId), 'Failed to dismiss');
  };

  const answerPendingApproval = async (
    toolCallId: string,
    { approved, reason }: { approved: boolean; reason?: string },
  ) => {
    const part = lastMessage?.parts
      .filter(isToolUIPart)
      .find((candidate) => candidate.toolCallId === toolCallId);

    if (part?.state !== 'approval-requested') return;

    setActionError(undefined);

    if (approved || reason) {
      toolOutputAdded.current = true;

      await chat.addToolApprovalResponse({ id: part.approval.id, approved, reason });

      return;
    }

    const chatId = request.current.chatId;

    if (chatId === undefined || !adapter.answerApproval) return;

    await settleCall(
      adapter.answerApproval(agent, chatId, toolCallId, { approved: false }),
      'Failed to deny',
    );
  };

  const handlers = useRef({ addToolOutput, answerPendingApproval, dismissPendingToolCall, submit });
  handlers.current = { addToolOutput, answerPendingApproval, dismissPendingToolCall, submit };

  const canDismiss = Boolean(adapter.dismissToolCall);
  const denyWithoutReason = Boolean(adapter.answerApproval);
  const toolLabels = agentEntry?.toolLabels;
  const toolIcons = agentEntry?.toolIcons;
  const ownRowTools = agentEntry?.ownRowTools;
  const { approvalToolCallIds, pendingToolCallIds } = waiting;

  const dockActions = useMemo<ToolActions>(
    () => ({
      addToolOutput: (options) => handlers.current.addToolOutput(options),
      dismissToolCall: canDismiss
        ? (toolCallId) => handlers.current.dismissPendingToolCall(toolCallId)
        : undefined,
      answerApproval: (toolCallId, answer) =>
        handlers.current.answerPendingApproval(toolCallId, answer),
      denyWithoutReason,
      pendingToolCallIds,
      isReadonly,
      channelLabel,
      toolLabels,
      toolIcons,
    }),
    [
      canDismiss,
      channelLabel,
      denyWithoutReason,
      isReadonly,
      pendingToolCallIds,
      toolIcons,
      toolLabels,
    ],
  );

  const toolActions = useMemo<ToolActions>(
    () => ({
      ...dockActions,
      aborted,
      liveOutput: liveOutput.outputs,
      ...(busy
        ? {}
        : { ask: (text: string) => void handlers.current.submit({ text, mentions: [] }, []) }),
      ...(isReadonly
        ? {}
        : {
            focusComposer: () => composerHandle.current?.focus(),
            attachFiles: (items: readonly ComposerAttachInput[]) =>
              composerHandle.current?.attach(items) ?? false,
          }),
    }),
    [aborted, busy, dockActions, isReadonly, liveOutput.outputs],
  );

  const escapeWaitingCard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (!(event.target instanceof Element) || !event.target.closest(WAITING_SELECTOR)) return;

    event.preventDefault();
    composerHandle.current?.focus();
  };

  const todos = todoList(chat.messages);

  const cards = useTodoCards(chat.messages);
  const detailState = useMemo<ChatDetailState>(
    () => ({
      level: detail.level,
      summaries: detail.summaries,
      toolLabels,
      ownRow: (part) =>
        hasOwnRow(part) ||
        cards.has(part.toolCallId) ||
        (aborted && (part.state === 'input-streaming' || part.state === 'input-available')) ||
        pendingToolCallIds.has(part.toolCallId) ||
        approvalToolCallIds.has(part.toolCallId) ||
        (ownRowTools?.includes(getToolName(part)) ?? false),
    }),
    [
      aborted,
      approvalToolCallIds,
      cards,
      detail.level,
      detail.summaries,
      ownRowTools,
      pendingToolCallIds,
      toolLabels,
    ],
  );

  const displayedChats = (chats.docs ?? []).map((chatDocument) =>
    String(chatDocument.id) === String(activeChatId) && !chatDocument.title
      ? { ...chatDocument, title: deriveChatTitle(chat.messages, fallbackTitle) }
      : chatDocument,
  );

  const profile = agentEntry?.profile;
  const displayName = profile?.name ?? agent;

  const timestampFor = (message: UIMessage) => {
    const createdAt = (message.metadata as { createdAt?: unknown } | undefined)?.createdAt;
    if (typeof createdAt === 'string' || typeof createdAt === 'number') return createdAt;
    const seen = renderedAt.current.get(message.id);
    if (seen) return seen;
    const now = new Date().toISOString();
    renderedAt.current.set(message.id, now);

    return now;
  };

  const defaultRenderMessage: MessageListProps['renderMessage'] = (message) => {
    const editing = editingMessageId === message.id;
    const streaming = pending && message.role === 'assistant' && message.id === lastMessage?.id;

    const branchable =
      message.role === 'assistant' &&
      !pending &&
      activeChatId !== undefined &&
      readonlyNotice === undefined &&
      adapter.branchChat;

    return (
      <ChatMessage
        key={message.id}
        message={message}
        pending={pending}
        streaming={streaming}
        timestamp={streaming ? undefined : timestampFor(message)}
        readAloud={message.role === 'assistant' && !pending && speak ? readAloud : undefined}
        editing={editing}
        onEdit={
          message.role === 'user' && !pending && !isReadonly
            ? () => setEditingMessageId(message.id)
            : undefined
        }
        onEditCancel={editing ? () => setEditingMessageId(undefined) : undefined}
        onEditSubmit={editing ? (prompt) => editMessage(message, prompt) : undefined}
        onBranch={branchable ? () => branchMessage(message) : undefined}
        UserMessageActions={UserMessageActions}
        AssistantMessageActions={AssistantMessageActions}
      />
    );
  };

  return (
    <ToolActionsContext value={toolActions}>
      <TodoViewContext value={todoView}>
        <TodoCardsContext value={cards}>
          <ChatShell
            panel={panel ?? <ChatPanel />}
            sidebar={renderSidebar?.({
              chats: displayedChats,
              activeChatId,
              selectChat,
              actions: mutate,
            })}
          >
            {chatTitle}
            {chat.messages.length === 0 && !history.loading ? (
              <div className="fb-chat__empty">
                {emptyContent ??
                  (GreetingComponent === false ? null : (
                    <GreetingComponent
                      avatar={profile?.avatar}
                      description={profile?.description}
                      logo={logo}
                      name={displayName}
                      onStarter={(text) => composerHandle.current?.fill(text)}
                      starters={profile?.starters}
                      userName={userName}
                    />
                  ))}
              </div>
            ) : (
              <ChatDetailContext value={detailState}>
                <WaitingDecisionsContext value={waiting.decisions}>
                  <MessageList
                    clock={clock}
                    icon={profile?.avatar ? <img src={profile.avatar} alt="" /> : icon}
                    messages={chat.messages}
                    pending={pending}
                    renderMessage={renderMessage ?? defaultRenderMessage}
                    onKeyDown={escapeWaitingCard}
                  />
                </WaitingDecisionsContext>
              </ChatDetailContext>
            )}
            <div ref={composerRef} className="fb-chat__composer">
              {pending && <PinnedTodos todos={todos} />}
              <ChatStatus
                aborted={aborted}
                abortedContent={abortedContent}
                error={error}
                errorContent={errorContent}
                warningContent={warningContent}
              />
              <QueuedMessages
                queued={queued}
                entries={queue.entries}
                busy={busy}
                filled={filled}
                onSteer={pending && adapter.steerMessage ? queue.steer : undefined}
                onSendNow={queue.sendNow}
                onEdit={queue.edit}
                onRemove={(entry) => queue.drop(({ id }) => id === entry.id)}
              />
              {(docked || Boolean(dockSlot)) && (
                <div className="fb-chat__dock">
                  {docked && (
                    <ToolActionsContext value={dockActions}>
                      {waiting.dockedParts.map((part) => (
                        <ToolPartCard key={part.toolCallId} part={part} placement="composer" />
                      ))}
                    </ToolActionsContext>
                  )}
                  {dockSlot}
                </div>
              )}
              {channelLabel ? (
                <ChannelConversationNotice
                  channelLabel={channelLabel}
                  branching={branching}
                  onBranch={
                    lastMessage && adapter.branchChat ? () => branchMessage(lastMessage) : undefined
                  }
                />
              ) : readonlyNotice !== undefined ? (
                readonlyNotice
              ) : (
                <Composer
                  ref={composerHandle}
                  AddMenu={AddMenu}
                  menuItems={composerMenuItems}
                  MicButton={MicButton}
                  SendButton={SendButton}
                  adapter={adapter}
                  commands={commands}
                  modelInputs={modelInputs}
                  modelName={modelName}
                  hidden={dockBlocking || docked}
                  pending={pending}
                  queueing={pending || queue.running || answering}
                  onBeforeSubmit={onBeforeSubmit}
                  onError={reportComposerError}
                  onFilledChange={setFilled}
                  onQueue={queue.enqueue}
                  onStop={stop}
                  onSubmit={submit}
                  placeholder={
                    waiting.decisions.inline.size > 0
                      ? 'Answer above, or add a follow-up'
                      : placeholder
                  }
                  afterAddMenu={afterAddMenu}
                  beforeModelPicker={beforeModelPicker}
                  modelPicker={modelPicker}
                />
              )}
            </div>
          </ChatShell>
        </TodoCardsContext>
      </TodoViewContext>
    </ToolActionsContext>
  );
}
