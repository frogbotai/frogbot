import type { Problem, ProblemEntry } from '@frogbotai/protocol';
import type { ApplyDisableErrors, PaginatedDocs, SelectType, TypeWithVersion } from 'frogbot';

import {
  aggregate,
  type AggregateOptions,
  type AggregateResult,
  type AggregateValues,
} from './aggregate.js';
import { forgotPassword, type ForgotPasswordOptions } from './auth/forgotPassword.js';
import { login, type LoginOptions, type LoginResult } from './auth/login.js';
import { me, type MeOptions, type MeResult } from './auth/me.js';
import { type RefreshOptions, type RefreshResult, refreshToken } from './auth/refreshToken.js';
import {
  resetPassword,
  type ResetPasswordOptions,
  type ResetPasswordResult,
} from './auth/resetPassword.js';
import { verifyEmail, type VerifyEmailOptions } from './auth/verifyEmail.js';
import { count, type CountOptions } from './collections/count.js';
import { create, type CreateOptions } from './collections/create.js';
import {
  type DeleteByIDOptions,
  type DeleteManyOptions,
  deleteOperation,
  type DeleteOptions,
} from './collections/delete.js';
import { find, type FindOptions } from './collections/find.js';
import { findByID, type FindByIDOptions } from './collections/findByID.js';
import { findVersionByID, type FindVersionByIDOptions } from './collections/findVersionByID.js';
import { findVersions, type FindVersionsOptions } from './collections/findVersions.js';
import { restoreVersion, type RestoreVersionByIDOptions } from './collections/restoreVersion.js';
import {
  update,
  type UpdateByIDOptions,
  type UpdateManyOptions,
  type UpdateOptions,
} from './collections/update.js';
import {
  type AILiveTranscriptionRequest,
  type AILiveTranscriptionUpdate,
  liveTranscription,
} from './liveTranscription.js';
import { memoryClient } from './memory.js';
import {
  search,
  searchMany,
  type SearchManyOptions,
  type SearchManyResult,
  type SearchOptions,
  type SearchResult,
} from './search.js';
import type {
  AuthCollectionSlug,
  BulkOperationResult,
  CollectionSlug,
  DataFromCollectionSlug,
  DefaultTypes,
  FrogBotSDKSend,
  FrogBotTypesShape,
  SelectFromCollectionSlug,
  TransformCollectionWithSelect,
} from './types.js';
import { buildSearchParams } from './utilities/buildSearchParams.js';

export type {
  AggregateFieldPath,
  AggregateGroup,
  AggregateGroupBy,
  AggregateOptions,
  AggregateResult,
  AggregateValue,
  AggregateValueResult,
  AggregateValues,
} from './aggregate.js';
export type { ForgotPasswordOptions } from './auth/forgotPassword.js';
export type { LoginOptions, LoginResult } from './auth/login.js';
export type { MeOptions, MeResult } from './auth/me.js';
export type { RefreshOptions, RefreshResult } from './auth/refreshToken.js';
export type { ResetPasswordOptions, ResetPasswordResult } from './auth/resetPassword.js';
export type { VerifyEmailOptions } from './auth/verifyEmail.js';
export type { CountOptions } from './collections/count.js';
export type { CreateOptions } from './collections/create.js';
export type {
  DeleteBaseOptions,
  DeleteByIDOptions,
  DeleteManyOptions,
  DeleteOptions,
} from './collections/delete.js';
export type { FindOptions } from './collections/find.js';
export type { FindByIDOptions } from './collections/findByID.js';
export type { FindVersionByIDOptions } from './collections/findVersionByID.js';
export type { FindVersionsOptions } from './collections/findVersions.js';
export type { RestoreVersionByIDOptions } from './collections/restoreVersion.js';
export type {
  UpdateBaseOptions,
  UpdateByIDOptions,
  UpdateManyOptions,
  UpdateOptions,
} from './collections/update.js';
export type {
  AILiveTranscriptionErrorCode,
  AILiveTranscriptionRequest,
  AILiveTranscriptionUpdate,
} from './liveTranscription.js';
export { AILiveTranscriptionError } from './liveTranscription.js';
export type {
  FrogBotSDKMemory,
  MemoryForgetOptions,
  MemoryListOptions,
  MemorySaveOptions,
  MemoryScopeOptions,
  MemorySearchOptions,
  MemoryUpdateOptions,
} from './memory.js';
export type {
  SearchHit,
  SearchManyCollection,
  SearchManyCollectionResult,
  SearchManyOptions,
  SearchManyResult,
  SearchOptions,
  SearchResult,
} from './search.js';
export type {
  AuthCollectionSlug,
  BulkOperationResult,
  CollectionSlug,
  DataFromCollectionSlug,
  DefaultTypes,
  FrogBotTypesShape,
  SelectFromCollectionSlug,
  TransformCollectionWithSelect,
  UntypedFrogBotSDKTypes,
  UploadCollectionSlug,
  WhereFromCollectionSlug,
} from './types.js';
export type { AgentManifest, AgentManifestEntry } from 'frogbot';

export type FrogBotSDKConfig = {
  baseURL: string;
  fetch?: typeof fetch;
  headers?: HeadersInit;
};

export type FrogBotRequestInit = Omit<RequestInit, 'body'> & {
  body?: BodyInit | null;
  json?: unknown;
};

export type FrogBotUpload = {
  id: string | number;
  filename: string;
  mimeType: string;
  [key: string]: unknown;
};

export type FrogBotUploadResponse = {
  doc: FrogBotUpload;
  message: string;
};

export type AIChatRequest = {
  model: string;
  messages: Array<{ role: string; content?: unknown; [key: string]: unknown }>;
  stream?: boolean | null;
  [key: string]: unknown;
};

export type AITranscriptionRequest = {
  model: string;
  file: File;
  response_format?: 'json' | 'text' | 'srt' | 'verbose_json' | 'vtt' | null;
  language?: string | null;
  prompt?: string | null;
  temperature?: number | null;
  timestamp_granularities?: 'word' | 'segment' | Array<'word' | 'segment'> | null;
};

export type AITranscriptionResult = {
  text: string;
  [key: string]: unknown;
};

export type AISpeechRequest = {
  model: string;
  input: string;
  voice?: string | null;
  response_format?: 'mp3' | 'opus' | 'aac' | 'flac' | 'wav' | 'pcm' | null;
};

/** One entry of a failed response's `errors`, in Payload's shape. */
export type FrogBotErrorDetail = ProblemEntry;

export type { Problem, ProblemField } from '@frogbotai/protocol';

/**
 * A failed FrogBot request. Reads the `Problem` body every FrogBot error sends; the gateway's
 * OpenAI-style `{ error }` body still gives `message` and `code`.
 */
export class FrogBotSDKError extends Error {
  /** Stable error code, like `memory.scope-full`. Look it up at https://docs.frogbot.ai/errors. */
  code: string;
  /** The next step to take, when the server gave one. */
  hint?: string;
  /** Whether the same request can succeed if sent again. */
  retryable: boolean;
  /** The `X-Request-Id` to quote when asking for help. */
  requestId?: string;
  /** The full problem body, when the server sent one. */
  problem?: Problem;
  errors: FrogBotErrorDetail[];
  response: Response;
  status: number;

  constructor({ body, response }: { body: unknown; response: Response }) {
    const problem = isProblem(body) ? body : undefined;
    const envelope = !problem ? readEnvelope(body) : undefined;
    const message =
      problem?.detail ?? envelope?.message ?? (response.statusText || `HTTP ${response.status}`);

    super(message);
    this.name = 'FrogBotSDKError';
    this.code = problem?.code ?? envelope?.code ?? `http.${response.status}`;
    this.hint = problem?.hint;
    this.retryable = problem?.retryable ?? (response.status === 429 || response.status >= 502);
    this.requestId = problem?.requestId ?? response.headers.get('x-request-id') ?? undefined;
    this.problem = problem;
    this.errors = problem?.errors ?? envelope?.errors ?? [{ message }];
    this.response = response;
    this.status = response.status;
  }
}

function isProblem(body: unknown): body is Problem {
  return (
    typeof body === 'object' &&
    body !== null &&
    typeof (body as Problem).code === 'string' &&
    typeof (body as Problem).detail === 'string' &&
    Array.isArray((body as Problem).errors)
  );
}

function readEnvelope(
  body: unknown,
): { message?: string; code?: string; errors?: FrogBotErrorDetail[] } | undefined {
  if (typeof body !== 'object' || body === null) return undefined;

  const { error, errors, message } = body as {
    error?: { message?: unknown; code?: unknown } | string;
    errors?: unknown;
    message?: unknown;
  };

  const list = Array.isArray(errors) ? (errors as FrogBotErrorDetail[]) : undefined;
  const nested = typeof error === 'object' && error !== null ? error : undefined;
  const text =
    (typeof nested?.message === 'string' ? nested.message : undefined) ??
    (typeof error === 'string' ? error : undefined) ??
    list?.[0]?.message ??
    (typeof message === 'string' ? message : undefined);

  return {
    message: text,
    code: typeof nested?.code === 'string' ? nested.code : undefined,
    errors: list,
  };
}

export class FrogBotSDK<T extends FrogBotTypesShape = DefaultTypes> {
  readonly baseURL: string;
  readonly fetch: typeof fetch;
  readonly headers: Headers;
  readonly ai = {
    chat: (body: AIChatRequest, init: FrogBotRequestInit = {}) =>
      this.request('/v1/chat/completions', {
        ...init,
        method: 'POST',
        json: body,
      }),
    transcribe: async (input: AITranscriptionRequest): Promise<AITranscriptionResult> => {
      const body = new FormData();
      body.append('model', input.model);
      body.append('file', input.file);
      if (input.response_format != null) body.append('response_format', input.response_format);
      if (input.language != null) body.append('language', input.language);
      if (input.prompt != null) body.append('prompt', input.prompt);
      if (input.temperature != null) body.append('temperature', String(input.temperature));
      const granularities = Array.isArray(input.timestamp_granularities)
        ? input.timestamp_granularities
        : input.timestamp_granularities == null
          ? []
          : [input.timestamp_granularities];

      for (const granularity of granularities) {
        body.append('timestamp_granularities[]', granularity);
      }

      const response = await this.request('/v1/audio/transcriptions', { method: 'POST', body });

      return response.json() as Promise<AITranscriptionResult>;
    },
    /** Live dictation: yields `{ text, final }` while `audio` streams in. See `AILiveTranscriptionRequest`. */
    streamTranscribe: (
      input: AILiveTranscriptionRequest,
      init: { signal?: AbortSignal } = {},
    ): AsyncGenerator<AILiveTranscriptionUpdate, void, undefined> =>
      liveTranscription((path, requestInit) => this.request(path, requestInit), input, init),
    speech: async (input: AISpeechRequest, init: FrogBotRequestInit = {}): Promise<Blob> => {
      const response = await this.request('/v1/audio/speech', {
        ...init,
        method: 'POST',
        json: input,
      });

      return response.blob();
    },
  };

  /** Memories over REST, run as the signed-in person. */
  readonly memory = memoryClient((args) => this.#send(args));

  constructor({ baseURL, fetch: customFetch, headers }: FrogBotSDKConfig) {
    this.baseURL = baseURL.replace(/\/$/, '');
    this.fetch = customFetch ?? globalThis.fetch.bind(globalThis);
    this.headers = new Headers(headers);
  }

  async request(path: string, incomingInit: FrogBotRequestInit = {}): Promise<Response> {
    const { json, ...requestInit } = incomingInit;
    const headers = new Headers(this.headers);
    new Headers(incomingInit.headers).forEach((value, key) => headers.set(key, value));
    const init: RequestInit = { ...requestInit, headers };

    if (json !== undefined) {
      headers.set('Content-Type', 'application/json');
      init.body = JSON.stringify(json);
    }

    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    const response = await this.fetch(`${this.baseURL}${normalizedPath}`, init);

    if (!response.ok) {
      let body: unknown;

      try {
        body = await response.clone().json();
      } catch {
        body = undefined;
      }

      throw new FrogBotSDKError({ body, response });
    }

    return response;
  }

  async upload(collection: string, file: File): Promise<FrogBotUpload> {
    const body = new FormData();
    body.append('file', file);
    body.append('_payload', '{}');
    const response = await this.request(`/${collection}`, { method: 'POST', body });
    const result = (await response.json()) as FrogBotUploadResponse;

    return result.doc;
  }

  aggregate<TSlug extends CollectionSlug<T>, const V extends AggregateValues<T, TSlug>>(
    options: AggregateOptions<T, TSlug, V>,
    init?: RequestInit,
  ): Promise<AggregateResult<T, TSlug, V>> {
    return aggregate(this.#send, options, init);
  }

  count<TSlug extends CollectionSlug<T>>(
    options: CountOptions<T, TSlug>,
    init?: RequestInit,
  ): Promise<{ totalDocs: number }> {
    return count(this.#send, options, init);
  }

  create<TSlug extends CollectionSlug<T>, TSelect extends SelectType>(
    options: CreateOptions<T, TSlug, TSelect>,
    init?: RequestInit,
  ): Promise<TransformCollectionWithSelect<T, TSlug, TSelect>> {
    return create(this.#send, options, init);
  }

  delete<TSlug extends CollectionSlug<T>, TSelect extends SelectFromCollectionSlug<T, TSlug>>(
    options: DeleteManyOptions<T, TSlug, TSelect>,
    init?: RequestInit,
  ): Promise<BulkOperationResult<T, TSlug, TSelect>>;

  delete<TSlug extends CollectionSlug<T>, TSelect extends SelectFromCollectionSlug<T, TSlug>>(
    options: DeleteByIDOptions<T, TSlug, TSelect>,
    init?: RequestInit,
  ): Promise<TransformCollectionWithSelect<T, TSlug, TSelect>>;

  delete<TSlug extends CollectionSlug<T>, TSelect extends SelectFromCollectionSlug<T, TSlug>>(
    options: DeleteOptions<T, TSlug, TSelect>,
    init?: RequestInit,
  ): Promise<
    BulkOperationResult<T, TSlug, TSelect> | TransformCollectionWithSelect<T, TSlug, TSelect>
  > {
    return deleteOperation(this.#send, options, init);
  }

  find<TSlug extends CollectionSlug<T>, TSelect extends SelectFromCollectionSlug<T, TSlug>>(
    options: FindOptions<T, TSlug, TSelect>,
    init?: RequestInit,
  ): Promise<PaginatedDocs<TransformCollectionWithSelect<T, TSlug, TSelect>>> {
    return find(this.#send, options, init);
  }

  findByID<
    TSlug extends CollectionSlug<T>,
    TDisableErrors extends boolean,
    TSelect extends SelectFromCollectionSlug<T, TSlug>,
  >(
    options: FindByIDOptions<T, TSlug, TDisableErrors, TSelect>,
    init?: RequestInit,
  ): Promise<ApplyDisableErrors<TransformCollectionWithSelect<T, TSlug, TSelect>, TDisableErrors>> {
    return findByID(this.#send, options, init);
  }

  findVersionByID<TSlug extends CollectionSlug<T>, TDisableErrors extends boolean>(
    options: FindVersionByIDOptions<T, TSlug, TDisableErrors>,
    init?: RequestInit,
  ): Promise<
    ApplyDisableErrors<TypeWithVersion<DataFromCollectionSlug<T, TSlug>>, TDisableErrors>
  > {
    return findVersionByID(this.#send, options, init);
  }

  findVersions<TSlug extends CollectionSlug<T>>(
    options: FindVersionsOptions<T, TSlug>,
    init?: RequestInit,
  ): Promise<PaginatedDocs<TypeWithVersion<DataFromCollectionSlug<T, TSlug>>>> {
    return findVersions(this.#send, options, init);
  }

  forgotPassword<TSlug extends AuthCollectionSlug<T>>(
    options: ForgotPasswordOptions<T, TSlug>,
    init?: RequestInit,
  ): Promise<{ message: string }> {
    return forgotPassword(this.#send, options, init);
  }

  login<TSlug extends AuthCollectionSlug<T>>(
    options: LoginOptions<T, TSlug>,
    init?: RequestInit,
  ): Promise<LoginResult<T, TSlug>> {
    return login(this.#send, options, init);
  }

  me<TSlug extends AuthCollectionSlug<T>>(
    options: MeOptions<T, TSlug>,
    init?: RequestInit,
  ): Promise<MeResult<T, TSlug>> {
    return me(this.#send, options, init);
  }

  refreshToken<TSlug extends AuthCollectionSlug<T>>(
    options: RefreshOptions<T, TSlug>,
    init?: RequestInit,
  ): Promise<RefreshResult<T, TSlug>> {
    return refreshToken(this.#send, options, init);
  }

  resetPassword<TSlug extends AuthCollectionSlug<T>>(
    options: ResetPasswordOptions<T, TSlug>,
    init?: RequestInit,
  ): Promise<ResetPasswordResult<T, TSlug>> {
    return resetPassword(this.#send, options, init);
  }

  restoreVersion<TSlug extends CollectionSlug<T>>(
    options: RestoreVersionByIDOptions<T, TSlug>,
    init?: RequestInit,
  ): Promise<DataFromCollectionSlug<T, TSlug>> {
    return restoreVersion(this.#send, options, init);
  }

  search<TSlug extends CollectionSlug<T>>(
    options: SearchOptions<T, TSlug>,
    init?: RequestInit,
  ): Promise<SearchResult<T, TSlug>> {
    return search(this.#send, options, init);
  }

  searchMany<const C extends readonly CollectionSlug<T>[]>(
    options: SearchManyOptions<T, C>,
    init?: RequestInit,
  ): Promise<SearchManyResult<T, C>> {
    return searchMany(this.#send, options, init);
  }

  update<TSlug extends CollectionSlug<T>, TSelect extends SelectFromCollectionSlug<T, TSlug>>(
    options: UpdateManyOptions<T, TSlug, TSelect>,
    init?: RequestInit,
  ): Promise<BulkOperationResult<T, TSlug, TSelect>>;

  update<TSlug extends CollectionSlug<T>, TSelect extends SelectFromCollectionSlug<T, TSlug>>(
    options: UpdateByIDOptions<T, TSlug, TSelect>,
    init?: RequestInit,
  ): Promise<TransformCollectionWithSelect<T, TSlug, TSelect>>;

  update<TSlug extends CollectionSlug<T>, TSelect extends SelectFromCollectionSlug<T, TSlug>>(
    options: UpdateOptions<T, TSlug, TSelect>,
    init?: RequestInit,
  ): Promise<
    BulkOperationResult<T, TSlug, TSelect> | TransformCollectionWithSelect<T, TSlug, TSelect>
  > {
    return update(this.#send, options, init);
  }

  verifyEmail<TSlug extends AuthCollectionSlug<T>>(
    options: VerifyEmailOptions<T, TSlug>,
    init?: RequestInit,
  ): Promise<{ message: string }> {
    return verifyEmail(this.#send, options, init);
  }

  #send: FrogBotSDKSend = ({ args = {}, file, init, json, method, path }) => {
    const requestInit: FrogBotRequestInit = { method, ...init };

    if (json && file) {
      const body = new FormData();

      body.append('file', file);
      body.append('_payload', JSON.stringify(json));
      requestInit.body = body;
    } else if (json) {
      requestInit.json = json;
    }

    return this.request(`${path}${buildSearchParams(args)}`, requestInit);
  };
}

export function createFrogBotSDK<T extends FrogBotTypesShape = DefaultTypes>(
  config: FrogBotSDKConfig,
): FrogBotSDK<T> {
  return new FrogBotSDK<T>(config);
}

export default FrogBotSDK;
