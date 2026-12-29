import type { GatewayConfig, ModelReasoningOption } from '@frogbotai/gateway';
import type { ModelModality } from '@frogbotai/protocol';
import type {
  DataContent,
  Experimental_EvaluationQuestion,
  Experimental_EvaluationResult,
  ModelMessage,
  Output,
  StopCondition,
  ToolChoice,
  ToolSet,
} from 'ai';
import type { experimental_evaluate, experimental_startVideo, JSONValue } from 'ai';

import type { CatalogModelId } from '../ai/generated.js';
import type { ProviderName } from '../ai/providerNames.js';
import type { PieceInstance } from '../pieces/types.js';
import type { Tool } from '../tools/types.js';
import type { FrogBotTypes } from '../types/generated.js';
import type { FrogBotRequest } from '../types/request.js';
import type { AIHooks, SanitizedAIHooks } from './hooks/types.js';

export type AIOutput = Output.Output;

type ProviderModelName<
  P extends ProviderName,
  Id extends CatalogModelId = CatalogModelId,
> = Id extends `${P}/${infer Model}` ? Model : never;

export type BuiltInProviderEntry<P extends ProviderName = ProviderName> = {
  /** Defaults to the provider's environment variable, such as `ANTHROPIC_API_KEY`. */
  apiKey?: string | undefined;
  models?: ProviderModelName<P>[];
};

type BedrockModels = {
  models?: ProviderModelName<'bedrock'>[];
  vocabularyName?: string;
};

export type BedrockProviderEntry = (
  | {
      region: string;
      accessKeyId?: never;
      secretAccessKey?: never;
      sessionToken?: never;
      credentialProvider?: never;
    }
  | {
      region?: string;
      accessKeyId: string;
      secretAccessKey: string;
      sessionToken?: string;
      credentialProvider?: never;
    }
  | {
      region?: string;
      credentialProvider: () => Promise<{
        accessKeyId: string;
        secretAccessKey: string;
        sessionToken?: string;
      }>;
      accessKeyId?: never;
      secretAccessKey?: never;
      sessionToken?: never;
    }
) &
  BedrockModels;

export type VertexProviderEntry = {
  project: string;
  location: string;
  /** Passed unchanged to google-auth-library; Application Default Credentials fill the rest. */
  googleAuthOptions?: Extract<
    GatewayConfig['providers']['vertex'],
    { googleAuthOptions?: unknown }
  >['googleAuthOptions'];
  /** Claude on Vertex. Its `location` overrides the shared one. */
  anthropic?: { location: string };
  models?: ProviderModelName<'vertex'>[];
  apiKey?: never;
};

type ProviderEntry<P extends ProviderName = ProviderName> = true | BuiltInProviderEntry<P>;

type BedrockEntry = true | BedrockProviderEntry;

type VertexEntry = true | VertexProviderEntry;

export type CustomProviderEntry = {
  type: 'openai-compatible';
  baseUrl: string;
  apiKey?: string;
  headers?: Record<string, string>;
  models: ModelConfig[];
};

export type ProviderConfig = {
  [K in ProviderName]?: K extends 'bedrock'
    ? BedrockEntry
    : K extends 'vertex'
      ? VertexEntry
      : ProviderEntry<K>;
} & {
  [customKey: string]: ProviderEntry | BedrockEntry | VertexEntry | CustomProviderEntry | undefined;
};

export type ModelMode =
  | 'chat'
  | 'embedding'
  | 'image_generation'
  | 'audio_speech'
  | 'audio_transcription'
  | 'rerank'
  | 'evaluate'
  | 'video_generation';

export type { ModelModality };

export type ModelConfig = {
  id: string;
  mode: ModelMode;
  name?: string;
  limit?: {
    context?: number;
    input?: number;
    output?: number;
  };
  cost?: {
    input?: number;
    output?: number;
    cache_read?: number;
  };
  modalities?: {
    input: ModelModality[];
    output: ModelModality[];
  };
  reasoning?: boolean;
  reasoningOptions?: readonly ModelReasoningOption[];
  tool_call?: boolean;
  structured_output?: boolean;
  temperature?: boolean;
  status?: 'alpha' | 'beta' | 'deprecated';
};

export type RouterConfig = {
  model: string;
};

/**
 * Decides whether `req` may call `model`: the ID or router slug a local operation was given, or
 * the resolved `provider/model` ID on an HTTP route. Return
 * `false` for a generic 403, or throw an error with a numeric `status` and a `code` to send
 * your own.
 */
export type AIAccessFn = (args: {
  req: FrogBotRequest;
  model: string;
}) => boolean | Promise<boolean>;

export type AIAccessConfig = {
  generate?: AIAccessFn;
  embed?: AIAccessFn;
  transcribe?: AIAccessFn;
  rerank?: AIAccessFn;
  evaluate?: AIAccessFn;
};

export type AIMethod =
  | 'generateText'
  | 'streamText'
  | 'embed'
  | 'embedMany'
  | 'generateImage'
  | 'generateSpeech'
  | 'transcribe'
  | 'generateVideo'
  | 'rerank'
  | 'evaluate';

/**
 * Span types emitted by `@ai-sdk/otel`. Matches `OpenTelemetrySpanType`
 * from `@ai-sdk/otel` without taking a hard dependency.
 */
export type AITelemetrySpanType =
  | 'operation'
  | 'step'
  | 'languageModel'
  | 'tool'
  | 'embedding'
  | 'reranking'
  | 'experimental_decision'
  | 'experimental_extraction';

export type AIEnrichSpanArgs = {
  spanType: AITelemetrySpanType;
  operationId: string;
  callId: string;
  runtimeContext: Record<string, unknown> | undefined;
};

/**
 * Custom attributes added to every AI SDK span. Returned attribute values
 * are stringified by `@ai-sdk/otel` before being attached to the span.
 */
export type AIEnrichSpan = (args: AIEnrichSpanArgs) => Record<string, unknown> | undefined;

export type AITelemetryConfig = {
  /** Auto-register `@ai-sdk/otel` if available. Default: `true`. */
  enabled?: boolean;
  /** User-provided span attributes merged on top of FrogBot's defaults. */
  enrichSpan?: AIEnrichSpan;
};

export type AICompactionConfig = {
  /** Summarize older messages when a chat nears its model's context window. Default: `true`. */
  auto?: boolean;
  /** Tokens kept free below the window. Default: 10% of the window, at least 16,000 when it fits. */
  buffer?: number;
  /** Tokens of the newest messages kept whole after the summary. Default: `15_000`. */
  keep?: number;
};

export type SanitizedAICompactionConfig = {
  auto: boolean;
  buffer?: number;
  keep: number;
};

export type AIChatConfig = {
  /** The agent New chat opens. It must be a configured agent that isn't `subagent` or `hidden`. Default: the first agent the person can use. */
  defaultAgent?: string;
  /** `false` hides the agent, model and reasoning pickers and ignores saved picks. Default: `true`. */
  pickers?: boolean;
  /** How agents consult each other with `ask_agent`. */
  asks?: AIChatAsksConfig;
};

export type AIChatAsksConfig = {
  /** How many consults deep a chain may go; an agent asked at the limit has no `ask_agent`. Default: `3`. */
  depth?: number;
  /** How many consults one run may have going at once; further asks get `{ error }`. Default: `4`. */
  parallel?: number;
};

export type AIConfig = {
  providers: ProviderConfig;
  routers?: Record<string, RouterConfig>;
  defaultModel?: ModelId;
  smallModel?: ModelId;
  /** How long chats are summarized to fit the model's context window. */
  compaction?: AICompactionConfig;
  transcriptionModel?: ModelId;
  /** Language the chat mic sends, and `streamTranscribe` uses when a call names none, as the vendor writes it (`en`, `es-US`). Unset: the vendor detects it. */
  transcriptionLanguage?: string;
  /** Text-to-speech model for reading AI replies aloud. Unset: no read aloud. */
  speechModel?: ModelId;
  /** Voice for `speechModel`. Unset: the provider's default voice. */
  speechVoice?: string;
  hooks?: AIHooks;
  access?: AIAccessConfig;
  /** Deployment identifier attached to telemetry spans. Default: `FROGBOT_DEPLOYMENT_ID` env or `'local'`. */
  deploymentId?: string;
  telemetry?: AITelemetryConfig;
  /** What New chat opens, and whether people can pick the agent and model. */
  chat?: AIChatConfig;
  /** How agent turns run, app-wide. An agent's own `turn` overrides it. */
  turn?: AITurnConfig;
};

/** How agent turns run, app-wide. */
export type AITurnConfig = {
  /**
   * Runs each agent turn as a `frogbot-run-turn` job, started at once in the same process, so a
   * turn can outlive the server it started on. Needs a long-running server or an external job
   * runner. An agent's `turn.job` overrides it either way.
   * @default false
   */
  job?: boolean;
};

export type SanitizedAITelemetryConfig = {
  enabled: boolean;
  enrichSpan?: AIEnrichSpan;
};

export type SanitizedAIConfig = {
  providers: ProviderConfig;
  /** Providers a `connections` piece links to: each user's linked account is their credential. */
  linkedProviders?: Readonly<Record<string, PieceInstance>>;
  routers: Record<string, RouterConfig>;
  defaultModel?: ModelId;
  smallModel?: ModelId;
  compaction: SanitizedAICompactionConfig;
  transcriptionModel?: ModelId;
  transcriptionLanguage?: string;
  speechModel?: ModelId;
  speechVoice?: string;
  hooks: SanitizedAIHooks;
  access: Required<AIAccessConfig>;
  telemetry: SanitizedAITelemetryConfig;
  chat?: AIChatConfig;
  turn?: AITurnConfig;
  usage: {
    slug: string;
  };
  _internal: {
    deploymentId: string;
  };
};

export type ModelId = FrogBotTypes['models'];

export type BaseAIOpts = {
  model: ModelId;
  req?: Partial<FrogBotRequest>;
  overrideAccess?: boolean;
};

export type GenerateTextOpts<O extends AIOutput = AIOutput> = BaseAIOpts &
  ({ prompt: string; messages?: never } | { prompt?: never; messages: ModelMessage[] }) & {
    instructions?: string;
    tools?: Tool[];
    toolChoice?: ToolChoice<ToolSet>;
    output?: O;
    stopWhen?: StopCondition<ToolSet> | StopCondition<ToolSet>[];
    maxOutputTokens?: number;
    temperature?: number;
    topP?: number;
    topK?: number;
    presencePenalty?: number;
    frequencyPenalty?: number;
    seed?: number;
    maxRetries?: number;
    timeout?: number;
    stopSequences?: string[];
    providerOptions?: Record<string, unknown>;
    abortSignal?: AbortSignal;
    headers?: Record<string, string>;
    onStepEnd?: (event: unknown) => void | Promise<void>;
  };

export type StreamTextOpts<O extends AIOutput = AIOutput> = GenerateTextOpts<O> & {
  onEnd?: (event: unknown) => void | Promise<void>;
  onError?: (event: { error: unknown }) => void | Promise<void>;
  onAbort?: (event: unknown) => void | Promise<void>;
};

export type EmbedOpts = BaseAIOpts & {
  value: string;
  abortSignal?: AbortSignal;
  headers?: Record<string, string>;
};

export type EmbedManyOpts = BaseAIOpts & {
  values: string[];
  maxParallelCalls?: number;
  abortSignal?: AbortSignal;
  headers?: Record<string, string>;
};

/** An image prompt: text, or text with input images to edit or follow (and an optional mask). */
export type GenerateImagePrompt =
  string | { text?: string; images: DataContent[]; mask?: DataContent };

export type GenerateImageOpts = BaseAIOpts & {
  prompt: GenerateImagePrompt;
  n?: number;
  size?: string;
  /** Width to height, such as `16:9`. */
  aspectRatio?: `${number}:${number}`;
  seed?: number;
  providerOptions?: Record<string, unknown>;
  abortSignal?: AbortSignal;
  headers?: Record<string, string>;
  /** How many times a failed request is sent again. Each one can be billed. @default 2 */
  maxRetries?: number;
};

export type GenerateSpeechOpts = BaseAIOpts & {
  text: string;
  voice?: string;
  speed?: number;
  providerOptions?: Record<string, unknown>;
  abortSignal?: AbortSignal;
};

export type TranscribeAudio = DataContent | URL | Blob | ReadableStream<Uint8Array>;

export type TranscribeOpts = BaseAIOpts & {
  audio: TranscribeAudio;
  language?: string;
  providerOptions?: Record<string, unknown>;
  abortSignal?: AbortSignal;
};

export type StreamTranscribeOpts = BaseAIOpts & {
  /** Raw audio chunks as they are recorded: bytes, or base64 strings. */
  audio: ReadableStream<Uint8Array | string>;
  /** The chunks' format, such as `{ type: 'audio/pcm', rate: 16000 }` for 16-bit mono PCM. */
  inputAudioFormat: { type: string; rate?: number };
  language?: string;
  providerOptions?: Record<string, unknown>;
  abortSignal?: AbortSignal;
};

type VideoCallOptions = Omit<
  Parameters<typeof experimental_startVideo>[0],
  'model' | 'providerOptions' | 'maxRetries' | 'maxVideosPerCall' | 'webhookUrl'
>;

/** A video prompt: text, or an image to animate with optional text. */
export type GenerateVideoPrompt = VideoCallOptions['prompt'];

export type GenerateVideoOpts = BaseAIOpts &
  VideoCallOptions & {
    providerOptions?: Record<string, unknown>;
  };

/** Options for `startVideo`: the same as `generateVideo`'s. */
export type StartVideoOpts = GenerateVideoOpts;

/** What `startVideo` returns: the reference to pass to `getVideoStatus`, from any process. */
export type StartVideoResult = {
  /** The provider's reference to the generation. It is JSON, so it can be stored. */
  operation: JSONValue;
  warnings: unknown[];
};

export type GetVideoStatusOpts = BaseAIOpts & {
  /** The `operation` that `startVideo` returned. */
  operation: JSONValue;
  abortSignal?: AbortSignal;
  headers?: Record<string, string>;
};

/** A finished video's bytes. */
export type GeneratedVideo = { uint8Array: Uint8Array; mediaType: string };

/** One check of a started video: still pending, failed with the provider's message, or done. */
export type GetVideoStatusResult =
  | { status: 'pending' }
  | { status: 'error'; error: string }
  | { status: 'completed'; videos: GeneratedVideo[]; warnings: unknown[] };

export type RerankOpts = BaseAIOpts & {
  query: string;
  documents: string[];
  topN?: number;
  abortSignal?: AbortSignal;
};

export type EvaluationQuestion = Experimental_EvaluationQuestion;

export type EvaluateOpts<QUESTIONS extends Record<string, EvaluationQuestion>> = BaseAIOpts &
  Omit<
    Parameters<typeof experimental_evaluate<QUESTIONS>>[0],
    'model' | 'questions' | '_internal'
  > & {
    questions: QUESTIONS;
  };

export type EvaluateResult<QUESTIONS extends Record<string, EvaluationQuestion>> =
  Experimental_EvaluationResult<QUESTIONS>;
