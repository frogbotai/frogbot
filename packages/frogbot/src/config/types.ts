import type { RootAdminConfig, SettingsEntry } from '../admin/types.js';
import type { AgentConfig } from '../agents/types.js';
import type { AIConfig } from '../ai/types.js';
import type { ChatArtifactsExtension } from '../artifacts/collection.js';
import type { DeployTarget } from '../bin/deploy/types.js';
import type { Access, CollectionAccess, CollectionConfig } from '../collections/config/types.js';
import type { ConnectionsConfig } from '../connections/types.js';
import type { DatabaseAdapter } from '../database/types.js';
import type { Endpoint } from '../endpoints/types.js';
import type { Block } from '../fields/config/types.js';
import type { FrogBot, InitOptions } from '../frogbot.js';
import type { JobsConfig } from '../jobs/types.js';
import type { MCPServer } from '../mcp/types.js';
import type { MemoryAdapter } from '../memory/types.js';
import type { EmailPiece } from '../pieces/email.js';
import type { Plugin } from '../plugin.js';
import type { AnyTool } from '../tools/types.js';
import type {
  Locale,
  PayloadCollectionConfig,
  PayloadConfig,
  SanitizedCollectionConfig,
} from '../types/payload.js';
import type { FrogBotArgs, FrogBotRequest } from '../types/request.js';
import type { StorageAdapter } from '../uploads/types.js';
import type { FrogBotSanitizedConfig } from './sanitized.js';

export type LivePreviewURLType = null | string | undefined;

export type LivePreviewURLArgs = {
  collectionConfig?: SanitizedCollectionConfig;
  data: Record<string, unknown>;
  locale: Locale;
  req: FrogBotRequest;
};

export type LivePreviewConfig = {
  breakpoints?: {
    height: number | string;
    label: string;
    name: string;
    width: number | string;
  }[];
  openByDefault?: boolean;
  url?:
    | ((args: LivePreviewURLArgs) => LivePreviewURLType | Promise<LivePreviewURLType>)
    | LivePreviewURLType;
};

export type RootLivePreviewConfig = LivePreviewConfig & {
  collections?: string[];
};

type PayloadPreview = NonNullable<NonNullable<PayloadCollectionConfig['admin']>['preview']>;

export type GeneratePreviewURL = (
  doc: Parameters<PayloadPreview>[0],
  options: FrogBotArgs<Parameters<PayloadPreview>[1]>,
) => ReturnType<PayloadPreview>;

type PayloadLocalizationConfig = Exclude<NonNullable<PayloadConfig['localization']>, false>;

type PayloadFilterAvailableLocales = NonNullable<
  PayloadLocalizationConfig['filterAvailableLocales']
>;

type LocalizationConfig = PayloadLocalizationConfig extends infer TConfig
  ? TConfig extends unknown
    ? Omit<TConfig, 'filterAvailableLocales'> & {
        filterAvailableLocales?: (
          args: FrogBotArgs<Parameters<PayloadFilterAvailableLocales>[0]>,
        ) => ReturnType<PayloadFilterAvailableLocales>;
      }
    : never
  : never;

type PayloadAfterErrorHook = NonNullable<NonNullable<PayloadConfig['hooks']>['afterError']>[number];

export type AfterErrorHook = (
  args: Omit<Parameters<PayloadAfterErrorHook>[0], 'req'> & { req: FrogBotRequest },
) => ReturnType<PayloadAfterErrorHook>;

export type RootHooks = {
  afterError?: AfterErrorHook[];
};

/** What `frogbot <name>` hands an app command. */
export type CLICommandContext = {
  /** Everything after the command name. */
  args: string[];
  /** The name the command was run as. */
  command: string;
  /** Resolves to the app config `frogbot` already loaded. */
  getConfig: () => Promise<FrogBotSanitizedConfig>;
  /** Boots one FrogBot instance on first call and returns it after; destroyed when the command ends. */
  getFrogBot: (options?: Omit<InitOptions, 'config'>) => Promise<FrogBot>;
};

/**
 * A command run by `frogbot <name>`. A thrown error prints and exits 1; otherwise `frogbot` exits with `process.exitCode ?? 0` once it resolves.
 * Set `summary`, `usage` and `group` on the function (`Object.assign(run, { summary })`) for `frogbot --help` to list it.
 */
export type CLICommand = ((context: CLICommandContext) => unknown | Promise<unknown>) & {
  /** One line for `frogbot --help`, such as `Export captured AI calls as JSONL`. */
  summary?: string;
  /** The arguments after `frogbot`, such as `export:captures [--output <file>]`. With it, `frogbot <name> --help` prints it and the summary instead of running the command. */
  usage?: string;
  /** The heading `frogbot --help` lists the command under. Default `Plugins`. */
  group?: string;
};

type FrogBotOverridden =
  | 'admin'
  | 'baseAccess'
  | 'blocks'
  | 'cli'
  | 'collections'
  | 'db'
  | 'email'
  | 'endpoints'
  | 'globals'
  | 'hooks'
  | 'jobs'
  | 'llmInstructions'
  | 'localAPI'
  | 'localization'
  | 'onInit'
  | 'plugins'
  | 'queryPresets'
  | 'secret'
  | 'storage'
  | 'telemetry';

type PayloadLLMInstructions = Exclude<NonNullable<PayloadConfig['llmInstructions']>, false>;

type PayloadQueryPresets = NonNullable<PayloadConfig['queryPresets']>;

export type OnInit = (frogbot: FrogBot) => Promise<void> | void;

export type FrogBotConfig = Omit<PayloadConfig, FrogBotOverridden> & {
  /** Access every collection starts from. Each function gets `FrogBotRequest`. */
  baseAccess?: { collections?: CollectionAccess };
  blocks?: Block[];
  /** Who may edit saved LLM instructions. `access` gets `FrogBotRequest`. */
  llmInstructions?: false | (Omit<PayloadLLMInstructions, 'access'> & { access?: Access });
  /** Saved list queries. Each `access` function gets `FrogBotRequest`. */
  queryPresets?: Omit<PayloadQueryPresets, 'access'> & {
    access: { [K in keyof PayloadQueryPresets['access']]?: Access };
  };
  /** Server-side secret used for tokens, cookies, and signing. */
  secret: string;
  /** Database adapter from a third-party package. */
  db: DatabaseAdapter;
  jobs?: JobsConfig;
  localization?: false | LocalizationConfig;
  /** Collections authored with FrogBot's `CollectionConfig`. */
  collections: CollectionConfig[];
  email?: EmailPiece | Promise<EmailPiece>;
  /** Agent configs registered at boot and exposed via frogbot.agents. */
  agents?: AgentConfig[];
  /** Standalone tools and MCP servers available to agents, outside of any piece. */
  tools?: readonly (AnyTool | MCPServer)[];
  /** Third-party account linking — which providers users can connect. */
  connections?: ConnectionsConfig;
  /** Memory adapter, such as `databaseMemory()`. Unset by default: no memory collection, no memory API. */
  memory?: MemoryAdapter;
  /** File storage adapters from `@frogbotai/storage-*`. The first also serves FrogBot's upload collections. */
  storage?: StorageAdapter[];
  /** Plugin pipeline — runs serially, in order, before sanitization. */
  plugins?: Plugin[];
  /** Pages added to the admin settings area, each with its own route. */
  settings?: SettingsEntry[];
  /** Root-level admin configuration. */
  admin?: RootAdminConfig;
  /** Root-level custom endpoints. Handler receives FrogBotRequest. */
  endpoints?: Endpoint[];
  /** Root-level hooks. `req` is `FrogBotRequest`. */
  hooks?: RootHooks;
  /** Runs once after FrogBot boots, with the initialized instance. */
  onInit?: OnInit | OnInit[];
  /** AI configuration — providers, routers, hooks, and access control. */
  ai?: AIConfig;
  cli?: {
    /** Commands `frogbot <name>` runs, keyed by lowercase name. One with a built-in's name replaces it. */
    commands?: Record<string, CLICommand>;
    /**
     * Targets `frogbot deploy <name>` runs, keyed by lowercase name; set by plugins, such as `dojo()`.
     * Can't reuse a core target's name (`docker`, `fly`, `gcp`, `aws`, `azure`).
     */
    deployTargets?: Record<string, DeployTarget>;
  };
  /**
   * Internal. Payload plugins that run inside Payload's `buildConfig`, for plugins that read
   * themselves back from Payload's `config.plugins`. Set by FrogBot plugins.
   */
  _payloadPlugins?: NonNullable<PayloadConfig['plugins']>;
  /**
   * Internal. Extends the chat artifacts collection and runs before a chat is deleted for good. Set
   * by FrogBot plugins.
   */
  _chatArtifacts?: ChatArtifactsExtension[];
};
