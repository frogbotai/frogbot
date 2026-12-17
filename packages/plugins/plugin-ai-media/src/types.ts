import type { CollectionSlug, FrogBotRequest, ModelId, ToolAccess, TypedCollection } from 'frogbot';
import type { ToolApprovalOption } from 'frogbot/tools';

/**
 * A file the agent can pass back as a reference: a record of an upload collection, or a file
 * pointer such as `asset:12` for a file attached in the chat.
 */
export type MediaReference = { collection: string; id: number | string } | { pointer: string };

/** A file a media tool saved. `pointer` is set where the file has one, such as `asset:12`. */
export type MediaFile = {
  id: number | string;
  collection: string;
  pointer?: string;
  filename: string;
  alt: string;
  width?: number;
  height?: number;
};

type DestinationData<TDoc, TInput> =
  | Partial<TDoc>
  | ((args: { req: FrogBotRequest; input: TInput }) => Partial<TDoc> | Promise<Partial<TDoc>>);

/**
 * Where a media tool saves its files: an upload collection, with the record's other fields as an
 * object or a function of the request and the call's input.
 */
export type MediaDestination<TInput = Record<string, unknown>> = {
  [S in UploadSlug]: { collection: S; data?: DestinationData<TypedCollection<S>, TInput> };
}[UploadSlug];

/** The slugs of upload collections: those whose documents have a `filename`. */
export type UploadSlug = {
  [S in CollectionSlug]: 'filename' extends keyof TypedCollection<S> ? S : never;
}[CollectionSlug];

/** Options every media tool kit takes. */
export type MediaToolsOptions<TInput> = {
  /** The models the agent may use, by ID. The first is the default. */
  models: readonly [ModelId, ...ModelId[]];
  /** Where files are saved. Unset, each file is a private file of the chat. */
  destination?: MediaDestination<TInput>;
  /** Whether the run's user is offered the tools. */
  access?: ToolAccess;
  /** Whether a person approves each call first. @default false */
  approval?: ToolApprovalOption;
};

/** What the agent passes to `generate_image`. */
export type GenerateImageInput = {
  prompt: string;
  alt: string;
  model?: string;
  n?: number;
  size?: `${number}x${number}`;
  aspectRatio?: `${number}:${number}`;
  seed?: number;
  references?: MediaReference[];
};

/** Options for `imageTools`. */
export type ImageToolsOptions = MediaToolsOptions<GenerateImageInput>;

/** What `generate_image` returns: the saved files, and any warnings the model gave. */
export type GenerateImageResult = { files: MediaFile[]; warnings?: unknown[] };
