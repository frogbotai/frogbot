import type { ChannelThreadReference, ChatManifest, TurnState } from '@frogbotai/protocol';
import type { ChatTransport, UIMessage } from 'ai';

import type { ArtifactSaveResult, StoredArtifact } from './artifacts/types.js';
import type { ToolPartValue } from './tool-registry.js';

export type ChatId = string | number;

export type ChatDocument = {
  id: ChatId;
  title?: string | null;
  agent: string;
  lastMessageAt?: string | null;
  channel?: string | null;
  channelLabel?: string | null;
  channelThread?: ChannelThreadReference | null;
};

export type ChatPage = {
  docs: ChatDocument[];
  page: number;
  totalDocs: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
};

export type ChatMessages = {
  messages: UIMessage[];
  queued: UIMessage[];
  /** The summaries of the messages' folded runs, by run key. */
  summaries?: Record<string, string>;
};

export type ChatRequestState = {
  chatId?: ChatId;
  model?: string;
  reasoning?: string;
};

export type ChatTransportOptions = {
  agent: string;
  request: () => ChatRequestState;
  onChatId: (chatId: ChatId) => void;
  /** Call it when the backend names the turn, before its first part, so Stop can reach it. */
  onTurnId?: (turnId: string) => void;
  /**
   * Called when a reconnect (`ChatTransport.reconnectToStream`) finds no reply in progress, so
   * the UI reloads the messages a dropped stream may have missed.
   */
  onNoReply?: () => void;
};

/** What permanently deleting a chat would lose with one of its VMs. `work` is `null` when the VM couldn't be checked. */
export type ChatVMWork = {
  chat: { id: ChatId; title: string | null };
  vm: { id: string; environment: string | null };
  work: { files: number; commits: number } | null;
};

export type ToolCallSettlement = {
  status: 'settled' | 'already-settled';
  allSettled: boolean;
  part: ToolPartValue;
};

export type UploadedAttachment = {
  id: ChatId;
  mediaType: string;
  text?: string;
};

type StoredAttachmentDetails = {
  filename: string;
  mediaType: string;
  filesize?: number;
};

/** A file's text, its bytes, or only its details when its tile draws neither, as for a PDF. */
export type StoredAttachment =
  | StoredAttachmentDetails
  | (StoredAttachmentDetails & { text: string })
  | (StoredAttachmentDetails & { blob: Blob });

/**
 * The chat UI's only route to a backend. Optional members are capabilities: the UI hides the
 * feature behind each one the adapter leaves out.
 */
export type ChatPlatformAdapter = {
  loadManifest: (options: { signal: AbortSignal }) => Promise<ChatManifest | null>;
  createTransport: (options: ChatTransportOptions) => ChatTransport<UIMessage>;
  listChats: (options: { agent?: string; page: number; limit: number }) => Promise<ChatPage>;
  getChat: (chatId: ChatId) => Promise<ChatDocument>;
  loadMessages: (chatId: ChatId) => Promise<ChatMessages>;
  renameChat?: (chatId: ChatId, title: string) => Promise<ChatDocument>;
  /** Moves the chat to the trash, where it can be restored. With it, deleting for good is a second step. */
  trashChat?: (chatId: ChatId) => Promise<void>;
  /** Takes the chat out of the trash. */
  restoreChat?: (chatId: ChatId) => Promise<void>;
  /** Deletes the chat for good. */
  deleteChat?: (chatId: ChatId) => Promise<void>;
  /** What `deleteChat` would lose, for each VM it deletes. The UI warns about it before deleting for good. */
  unsavedWork?: (chatId: ChatId) => Promise<ChatVMWork[]>;
  exportChat?: (chatId: ChatId) => Promise<void>;
  updateChatAgent?: (chatId: ChatId, agent: string) => Promise<ChatDocument>;
  branchChat?: (chatId: ChatId, messageId: string) => Promise<ChatId>;
  /** Summarizes the chat's older messages now; the UI reloads the messages after. */
  compactChat?: (chatId: ChatId) => Promise<void>;
  suggestChatTitle?: (chatId: ChatId) => Promise<string | undefined>;
  loadTurnState?: (agent: string, chatId: ChatId) => Promise<TurnState>;
  /**
   * Stops the running turn `turnId` on the server, wherever it runs. Without it, Stop only stops
   * reading, and a turn that outlives its request keeps running.
   */
  stopTurn?: (agent: string, chatId: ChatId, turnId: string) => Promise<void>;
  dismissToolCall?: (
    agent: string,
    chatId: ChatId,
    toolCallId: string,
  ) => Promise<ToolCallSettlement>;
  /** Answers a tool approval through the server; the UI uses it for a denial without a reason. */
  answerApproval?: (
    agent: string,
    chatId: ChatId,
    toolCallId: string,
    answer: { approved: boolean; reason?: string },
  ) => Promise<ToolCallSettlement>;
  uploadAttachment?: (file: File) => Promise<UploadedAttachment>;
  readAttachment?: (
    id: ChatId,
    options: {
      signal: AbortSignal;
      /**
       * `'blob'` asks for the stored bytes even when the asset also has extracted `text`, as Word,
       * Excel and PowerPoint files do: the side panel's viewers and Download need the real file.
       * Without it, the adapter may return only a file's details, and the UI asks again with
       * `'blob'` when it needs the bytes.
       */
      as?: 'blob';
    },
  ) => Promise<StoredAttachment>;
  /** Loads an artifact for the side panel. Without it and `saveArtifact`, artifacts don't open. */
  readArtifact?: (id: ChatId, options: { signal: AbortSignal }) => Promise<StoredArtifact>;
  /** Saves a person's edit on top of `revision`, the one it was made from. */
  saveArtifact?: (
    id: ChatId,
    change: { content: unknown; revision: number },
  ) => Promise<ArtifactSaveResult>;
  /** Saves a file to the app's file store, such as a document from the side panel. */
  saveFile?: (file: File) => Promise<void>;
  /** Transcribes a recorded clip. The mic uses it when the adapter has no `dictate`. */
  transcribe?: (file: File) => Promise<string>;
  /**
   * Live dictation: the mic passes its audio as it records, and the adapter reports text as it
   * arrives. Each update is the whole current segment, `final` once it won't change. Stopping the mic
   * ends the stream's tracks and aborts `signal`; report what is left, then resolve. The mic calls it
   * only when the manifest has `dictate: true`, and then never calls `transcribe`.
   */
  dictate?: (options: {
    stream: MediaStream;
    signal: AbortSignal;
    onText: (update: { text: string; final: boolean }) => void;
  }) => Promise<void>;
  /** Turns text into audio for read aloud; the UI plays the returned blob. */
  speak?: (text: string, options: { signal: AbortSignal }) => Promise<Blob>;
  buildMetadata?: (
    message: UIMessage,
  ) => Record<string, unknown> | Promise<Record<string, unknown>>;
  executeClientTool?: (name: string, input: unknown) => unknown;
  /** Hands a queued message to the running turn, which takes it at its next step. */
  steerMessage?: (chatId: ChatId, message: UIMessage) => Promise<void>;
};

export type ChatAdapterErrorCode = 'conflict' | 'file-unreadable' | 'file-too-large';

/** An adapter failure the chat UI recovers from or explains, keyed by `code`. */
export class ChatAdapterError extends Error {
  readonly code: ChatAdapterErrorCode;

  constructor(code: ChatAdapterErrorCode, message: string = code, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ChatAdapterError';
    this.code = code;
  }
}
