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
  autoApprove?: boolean | null;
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
  /** The chat's mode: the one its newest message that isn't queued was sent with. */
  mode?: string;
};

/** How far a person's approval reaches: this call only, or every call with the same grant. */
export type ApprovalScope = 'once' | 'chat';

/** A person's answer to a tool call waiting for approval. */
export type ApprovalAnswer = {
  approved: boolean;
  reason?: string;
  /** `'chat'` also allows later calls with the same grant in this chat. Default: `'once'`. */
  scope?: ApprovalScope;
  /** Switches the chat to this mode before the turn continues. */
  mode?: string;
};

export type ChatRequestState = {
  chatId?: ChatId;
  model?: string;
  reasoning?: string;
  /** Sent when the request creates a chat, to start it with Auto-approve on. */
  autoApprove?: boolean;
  /** The mode the person picked, sent with each message and approval. */
  mode?: string;
  /** The scope of each approval answered in the chat, by tool call id. */
  approvalScopes?: Readonly<Record<string, ApprovalScope>>;
};

export type ChatTransportOptions = {
  agent: string;
  request: () => ChatRequestState;
  onChatId: (chatId: ChatId) => void;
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

export type StoredAttachment = {
  filename: string;
  mediaType: string;
  filesize?: number;
} & ({ text: string } | { blob: Blob });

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
  deleteChat?: (chatId: ChatId) => Promise<void>;
  exportChat?: (chatId: ChatId) => Promise<void>;
  updateChatAgent?: (chatId: ChatId, agent: string) => Promise<ChatDocument>;
  branchChat?: (chatId: ChatId, messageId: string) => Promise<ChatId>;
  /** Summarizes the chat's older messages now; the UI reloads the messages after. */
  compactChat?: (chatId: ChatId) => Promise<void>;
  suggestChatTitle?: (chatId: ChatId) => Promise<string | undefined>;
  loadTurnState?: (agent: string, chatId: ChatId) => Promise<TurnState>;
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
    answer: ApprovalAnswer,
  ) => Promise<ToolCallSettlement>;
  setAutoApprove?: (chatId: ChatId, autoApprove: boolean) => Promise<ChatDocument>;
  uploadAttachment?: (file: File) => Promise<UploadedAttachment>;
  readAttachment?: (
    id: ChatId,
    options: {
      signal: AbortSignal;
      /**
       * `'blob'` asks for the stored bytes even when the asset also has extracted `text`, as Word,
       * Excel and PowerPoint files do: the side panel's viewers and Download need the real file.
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
  transcribe?: (file: File) => Promise<string>;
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
