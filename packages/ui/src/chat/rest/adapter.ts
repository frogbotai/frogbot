import type { ChatManifest, TurnState } from '@frogbotai/protocol';
import {
  type AgentManifest,
  createFrogBotSDK,
  type FrogBotRequestInit,
  type FrogBotSDK,
  FrogBotSDKError,
} from '@frogbotai/sdk';
import type { ManifestResponse } from 'frogbot';

import {
  ChatAdapterError,
  type ChatDocument,
  type ChatId,
  type ChatPage,
  type ChatPlatformAdapter,
  type ChatVMWork,
  type StoredAttachment,
  type ToolCallSettlement,
} from '../adapter.js';
import type { ArtifactSaveResult, StoredArtifact } from '../artifacts/types.js';
import { kindFrom } from '../attachment-kind.js';
import { type MessageDocument, messageDocumentToUIMessage, messageSummaries } from '../messages.js';
import { dictateLive } from './dictate.js';
import { FrogBotChatTransport, prepareChatRequest } from './transport.js';

export type RestChatAdapterOptions = {
  apiBase?: string;
  fetch: typeof globalThis.fetch;
  headers?: HeadersInit | (() => HeadersInit | Promise<HeadersInit>);
  chatsSlug?: string;
  messagesSlug?: string;
  assetsSlug?: string;
  artifactsSlug?: string;
};

type ChatSlug = 'chatsSlug' | 'messagesSlug' | 'assetsSlug' | 'artifactsSlug';

type StoredAsset = {
  filename: string;
  mimeType: string;
  filesize?: number | null;
  text?: string | null;
};

function toStoredArtifact(doc: StoredArtifact): StoredArtifact {
  const { id, kind, title, content, revision, updatedBy } = doc;

  return { id, kind, title: title ?? null, content, revision, updatedBy };
}

function segment(value: ChatId) {
  return encodeURIComponent(String(value));
}

function isFileRefusal(error: FrogBotSDKError): boolean {
  if (error.status !== 400) return false;

  const [detail] = error.errors;
  const data = detail?.data as { errors?: { path?: unknown }[] } | undefined;

  return Boolean(data?.errors?.some((entry) => entry.path === 'file'));
}

async function chatRequest<T>(
  sdk: FrogBotSDK,
  path: string,
  init?: FrogBotRequestInit,
): Promise<T> {
  const response = await sdk.request(path, init);

  return response.status === 204 ? (undefined as T) : (response.json() as Promise<T>);
}

function createSDK({ apiBase = '/api', fetch, headers }: RestChatAdapterOptions): FrogBotSDK {
  return createFrogBotSDK({
    baseURL: apiBase,
    fetch: async (input, init) => {
      const merged = new Headers(await (typeof headers === 'function' ? headers() : headers));

      new Headers(init?.headers).forEach((value, key) => merged.set(key, value));

      return fetch(input, { ...init, headers: merged });
    },
  });
}

/** Builds the chat adapter for a FrogBot server's REST API. */
export function createRestChatAdapter(options: RestChatAdapterOptions): ChatPlatformAdapter {
  const sdk = createSDK(options);
  let serverManifest: Promise<ManifestResponse> | undefined;
  let pending: Promise<ManifestResponse> | undefined;

  const fetchServerManifest = () => {
    const current: Promise<ManifestResponse> = chatRequest<ManifestResponse>(sdk, '/frogbot').then(
      (manifest) => {
        if (pending === current) pending = undefined;

        return manifest;
      },
      (error: unknown) => {
        if (pending === current) pending = undefined;
        if (serverManifest === current) serverManifest = undefined;

        throw error;
      },
    );

    serverManifest = pending = current;

    return current;
  };

  const loadServerManifest = () => serverManifest ?? fetchServerManifest();

  const slug = async (name: ChatSlug) => {
    const given = options[name];

    if (given) return given;

    const { chat } = await loadServerManifest();

    if (!chat.enabled) throw new Error('FrogBot chat is disabled');

    const value = chat[name];

    if (!value) throw new Error(`This FrogBot server's manifest has no ${name}`);

    return value;
  };

  const chatPath = async (chatId: ChatId) =>
    `/${encodeURIComponent(await slug('chatsSlug'))}/${segment(chatId)}`;

  const patchChat = async (chatId: ChatId, data: Partial<ChatDocument>) =>
    chatRequest<ChatDocument>(sdk, await chatPath(chatId), {
      method: 'PATCH',
      json: data,
    });

  const fileExists = async (path: string, signal: AbortSignal) => {
    try {
      const response = await sdk.request(path, { headers: { Range: 'bytes=0-0' }, signal });

      await response.body?.cancel();

      return true;
    } catch {
      signal.throwIfAborted();

      return false;
    }
  };

  const settle = async (agent: string, chatId: ChatId, body: Record<string, unknown>) => {
    const path = `/agents/${encodeURIComponent(agent)}/chats/${segment(chatId)}/settle`;

    const result = await chatRequest<{ settlement: ToolCallSettlement }>(sdk, path, {
      method: 'POST',
      json: body,
    }).catch((error: unknown) => {
      if (!(error instanceof FrogBotSDKError) || error.status !== 409) throw error;

      const conflict = error.problem?.data as { settlement?: ToolCallSettlement } | undefined;

      if (!conflict?.settlement) {
        throw new ChatAdapterError('conflict', error.message, { cause: error });
      }

      return { settlement: conflict.settlement };
    });

    return result.settlement;
  };

  const stopTurn = async (agent: string, chatId: ChatId, turnId: string) => {
    await chatRequest(sdk, `/agents/${encodeURIComponent(agent)}/chats/${segment(chatId)}/stop`, {
      method: 'POST',
      json: { turnId },
    }).catch((error: unknown) => {
      if (!(error instanceof FrogBotSDKError) || error.status !== 409) throw error;
    });
  };

  return {
    loadManifest: async ({ signal }): Promise<ChatManifest | null> => {
      const [server, agents] = await Promise.all([
        pending ?? fetchServerManifest(),
        chatRequest<AgentManifest>(sdk, '/agents', { signal }),
      ]);

      if (!server.chat.enabled) return null;

      return {
        defaultAgent: agents.defaultAgent,
        agents: agents.agents.map((entry) => {
          const profile = server.agents.find(({ slug }) => slug === entry.slug)?.profile;

          return profile ? { ...entry, profile } : entry;
        }),
        transcribe: server.ai.transcribe !== false,
        ...(server.ai.transcribe && server.ai.transcribe.stream ? { dictate: true } : {}),
        speak: server.ai.speak !== false,
        ...(agents.pickers === false ? { pickers: false } : {}),
        ...(server.detail ? { detail: server.detail } : {}),
        ...(server.files ? { files: true } : {}),
      };
    },
    createTransport: ({ agent, request, onChatId, onTurnId, onNoReply }) =>
      new FrogBotChatTransport({
        agentSlug: agent,
        sdk,
        onChatId,
        onNoReply,
        reconnectChatId: () => request().chatId,
        onTurnId,
        stopTurn: (chatId, turnId) => stopTurn(agent, chatId, turnId),
        prepareSendMessagesRequest: prepareChatRequest(request),
      }),
    listChats: async ({ agent, page, limit }) => {
      const params = new URLSearchParams({
        depth: '0',
        sort: '-lastMessageAt',
        page: String(page),
        limit: String(limit),
        'where[and][0][kind][not_equals]': 'consult',
        'where[and][1][kind][not_equals]': 'thread',
      });

      if (agent) params.set('where[agent][equals]', agent);

      return chatRequest<ChatPage>(
        sdk,
        `/${encodeURIComponent(await slug('chatsSlug'))}?${params}`,
      );
    },
    getChat: async (chatId) => chatRequest<ChatDocument>(sdk, `${await chatPath(chatId)}?depth=0`),
    loadMessages: async (chatId) => {
      const params = new URLSearchParams({
        depth: '0',
        limit: '0',
        sort: 'createdAt,id',
        'where[chat][equals]': String(chatId),
      });

      const page = await chatRequest<{ docs: MessageDocument[] }>(
        sdk,
        `/${encodeURIComponent(await slug('messagesSlug'))}?${params}`,
      );

      return {
        messages: page.docs
          .filter(({ status }) => status !== 'queued')
          .map(messageDocumentToUIMessage),
        queued: page.docs
          .filter(({ status }) => status === 'queued')
          .map(messageDocumentToUIMessage),
        summaries: messageSummaries(page.docs),
      };
    },
    renameChat: (chatId, title) => patchChat(chatId, { title }),
    updateChatAgent: (chatId, agent) => patchChat(chatId, { agent }),
    trashChat: async (chatId) => {
      await chatRequest(sdk, await chatPath(chatId), {
        method: 'PATCH',
        json: { deletedAt: new Date().toISOString() },
      });
    },
    restoreChat: async (chatId) => {
      await chatRequest(sdk, `${await chatPath(chatId)}?trash=true`, {
        method: 'PATCH',
        json: { deletedAt: null },
      });
    },
    deleteChat: async (chatId) => {
      await chatRequest(sdk, await chatPath(chatId), { method: 'DELETE' });
    },
    unsavedWork: async (chatId) => {
      const params = new URLSearchParams({ 'where[id][equals]': String(chatId), trash: 'true' });
      const { vms } = await chatRequest<{ vms: ChatVMWork[] }>(
        sdk,
        `/frogbot/chat/unsaved-work?${params}`,
      );

      return vms;
    },
    branchChat: async (chatId, messageId) => {
      const result = await chatRequest<{ chatId: ChatId }>(sdk, '/frogbot/chat/branch', {
        method: 'POST',
        json: { chatId, messageId },
      });

      return result.chatId;
    },
    compactChat: async (chatId) => {
      await chatRequest(sdk, '/frogbot/chat/compact', {
        method: 'POST',
        json: { chatId },
      });
    },
    suggestChatTitle: async (chatId) => {
      const result = await chatRequest<{ suggestion: string | null }>(
        sdk,
        '/frogbot/chat/suggest-title',
        { method: 'POST', json: { chatId } },
      );

      return result.suggestion ?? undefined;
    },
    loadTurnState: async (agent, chatId) => {
      const { state } = await chatRequest<{ state: TurnState }>(
        sdk,
        `/agents/${encodeURIComponent(agent)}/chats/${segment(chatId)}/pending`,
      );

      return state;
    },
    stopTurn,
    dismissToolCall: (agent, chatId, toolCallId) =>
      settle(agent, chatId, { toolCallId, dismissed: true }),
    answerApproval: (agent, chatId, toolCallId, { approved, reason }) =>
      settle(agent, chatId, { toolCallId, approved, ...(reason ? { reason } : {}) }),
    uploadAttachment: async (file) => {
      try {
        const uploaded = await sdk.upload(await slug('assetsSlug'), file);

        return {
          id: uploaded.id,
          mediaType: uploaded.mimeType,
          ...(typeof uploaded.text === 'string' ? { text: uploaded.text } : {}),
        };
      } catch (error) {
        if (!(error instanceof FrogBotSDKError)) throw error;

        if (isFileRefusal(error)) {
          throw new ChatAdapterError('file-unreadable', error.message, { cause: error });
        }

        if (error.status === 413) {
          throw new ChatAdapterError('file-too-large', error.message, { cause: error });
        }

        throw error;
      }
    },
    readAttachment: async (id, { as, signal }): Promise<StoredAttachment> => {
      const collectionPath = `/${encodeURIComponent(await slug('assetsSlug'))}`;
      const asset = await chatRequest<StoredAsset>(
        sdk,
        `${collectionPath}/${segment(id)}?depth=0`,
        { signal },
      );

      signal.throwIfAborted();

      if (!asset.filename || !asset.mimeType) throw new Error('Attachment unavailable');

      const stored = { filename: asset.filename, mediaType: asset.mimeType };

      if (typeof asset.text === 'string' && as !== 'blob') return { ...stored, text: asset.text };

      const details = {
        ...stored,
        ...(asset.filesize == null ? {} : { filesize: asset.filesize }),
      };

      const path = `${collectionPath}/file/${encodeURIComponent(asset.filename)}`;

      if (as !== 'blob' && kindFrom(stored) === 'pdf' && (await fileExists(path, signal))) {
        return details;
      }

      const response = await sdk.request(path, { signal });

      return { ...details, blob: await response.blob() };
    },
    saveFile: async (file) => {
      const { files } = await loadServerManifest();

      if (!files) throw new Error('This FrogBot server has no file store');

      await sdk.upload(files.slug, file);
    },
    readArtifact: async (id, { signal }) => {
      const path = `/${encodeURIComponent(await slug('artifactsSlug'))}/${segment(id)}?depth=0`;

      return toStoredArtifact(await chatRequest<StoredArtifact>(sdk, path, { signal }));
    },
    saveArtifact: async (id, { content, revision }): Promise<ArtifactSaveResult> => {
      const path = `/${encodeURIComponent(await slug('artifactsSlug'))}/${segment(id)}?depth=0`;

      try {
        const { doc } = await chatRequest<{ doc: StoredArtifact }>(sdk, path, {
          method: 'PATCH',
          json: { content, revision },
        });

        return { saved: toStoredArtifact(doc) };
      } catch (error) {
        const conflict =
          error instanceof FrogBotSDKError && error.status === 409
            ? (error.problem?.data as Extract<
                ArtifactSaveResult,
                { conflict: unknown }
              >['conflict'])
            : undefined;

        if (conflict && typeof conflict.currentRevision === 'number') return { conflict };

        throw error;
      }
    },
    transcribe: async (file) => {
      const { ai } = await loadServerManifest();

      if (!ai.transcribe) throw new Error('Transcription is not available');

      const { model, language } = ai.transcribe;
      const result = await sdk.ai.transcribe({ file, model, ...(language && { language }) });

      return result.text;
    },
    dictate: async (options) => {
      const { ai } = await loadServerManifest();

      if (!ai.transcribe || !ai.transcribe.stream) throw new Error('Transcription is unavailable');

      const { model, language } = ai.transcribe;

      await dictateLive({ ...options, sdk, model, ...(language && { language }) });
    },
    speak: async (text, { signal }) => {
      const { ai } = await loadServerManifest();

      if (!ai.speak) throw new Error('Read aloud is not available');

      const { model, voice } = ai.speak;

      return sdk.ai.speech({ model, input: text, ...(voice && { voice }) }, { signal });
    },
  };
}
