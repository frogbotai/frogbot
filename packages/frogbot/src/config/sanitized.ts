import type { SettingsEntry } from '../admin/types.js';
import type { SanitizedAgentConfig } from '../agents/types.js';
import type { SanitizedAIConfig } from '../ai/types.js';
import type { DeployTarget } from '../bin/deploy/types.js';
import type { SanitizedChatConfig } from '../chat/types.js';
import type { CollectionBeforeSignInHook } from '../collections/config/types.js';
import type { SanitizedConnectionsConfig } from '../connections/types.js';
import type { FlattenedBlock } from '../fields/config/types.js';
import type { FrogBot } from '../frogbot.js';
import type { MemoryAdapter } from '../memory/types.js';
import type { SanitizedPiecesConfig } from '../pieces/types.js';
import type { SearchIndexDescriptors } from '../search/types.js';
import type { IngressRegistry } from '../triggers/types.js';
import type { SanitizedFilesConfig } from '../uploads/types.js';
import type { VMAdapter } from '../vm/types.js';
import type { CLICommand } from './types.js';

export type SanitizedCollectionMeta = {
  slug: string;
  auth: boolean;
  /** The collection's `beforeSignIn` hooks, after plugins, read when a sign-in completes. */
  beforeSignIn?: CollectionBeforeSignInHook[];
  search?: SearchIndexDescriptors;
};

/** The routes FrogBot binds to, after defaults. */
export type SanitizedRoutes = {
  /** The admin panel's base path. @default '/' */
  admin: string;
  /** The base path of the REST API. @default '/api' */
  api: string;
  /** The GraphQL endpoint. @default '/graphql' */
  graphQL: string;
  /** The GraphQL playground. @default '/graphql-playground' */
  graphQLPlayground: string;
};

export type FrogBotSanitizedConfig = {
  admin: {
    importMap?: {
      autoGenerate?: boolean;
    };
    /** The auth collection that signs in to the admin panel: `admin.user`, or the first auth collection. */
    user: string;
  };
  collections: SanitizedCollectionMeta[];
  secret: string;
  port?: number;
  onInit?: (frogbot: FrogBot) => Promise<void> | void;
  ai?: SanitizedAIConfig;
  agents?: SanitizedAgentConfig[];
  chat: SanitizedChatConfig;
  cli: { commands: Record<string, CLICommand>; deployTargets: Record<string, DeployTarget> };
  connections: SanitizedConnectionsConfig;
  files?: SanitizedFilesConfig;
  memory?: MemoryAdapter;
  vm?: VMAdapter;
  pieces: SanitizedPiecesConfig;
  settings: SettingsEntry[];
  typescript?: {
    autoGenerate?: boolean;
  };
  /** The config's `custom`, unchanged, or `{}`: server-only data plugins keep for themselves. */
  custom: Record<string, unknown>;
  /** The blocks the config lists, which `blocks` fields name by slug. Filled once the app has started. */
  blocks: FlattenedBlock[];
  /** The prefix of every cookie FrogBot sets, for example `frogbot-token`. @default 'frogbot' */
  cookiePrefix: string;
  /** The app's routes, after defaults. Filled once the app has started. */
  routes: SanitizedRoutes;
  /** The app's absolute URL, such as `https://example.com`, or `''` when the config sets none. */
  serverURL: string;

  /** @internal — not part of the public API. */
  _internal: {
    payloadConfig: Promise<import('payload').SanitizedConfig>; // eslint-disable-line @typescript-eslint/consistent-type-imports -- keeps payload out of the static import graph
    noEmail: boolean;
    triggers: IngressRegistry;
    autonumbers: AutonumberEntry[];
    /** Filled once Payload has built the config. */
    autonumberKeys: AutonumberKeyEntry[];
  };
};

/** @internal — not part of the public API. */
export type AutonumberEntry = {
  collection: string;
  path: string;
  scope?: AutonumberScope;
};

/** @internal — not part of the public API. */
export type AutonumberScope = {
  name: string;
  path: string;
};

/** @internal — an `autonumberKeyField` as declared, before its fields are checked. */
export type AutonumberKeyDeclaration = {
  collection: string;
  path: string;
  /** The sibling number field's name and path. */
  number: { name: string; path: string };
  prefix: string;
};

/** @internal — not part of the public API. */
export type AutonumberKeyEntry = {
  collection: string;
  path: string;
  number: AutonumberEntry & { scope: AutonumberScope };
  prefix: { collection: string; path: string };
};
