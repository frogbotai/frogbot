import { isApiKeyStrategy } from '@frogbotai/plugin-api-keys';
import type { MCPPluginConfig } from '@payloadcms/plugin-mcp';
import { mcpPlugin as payloadMcpPlugin } from '@payloadcms/plugin-mcp';
import { definePlugin, type FrogBotConfig, type OnInit, type Plugin } from 'frogbot';
import type { Config as PayloadConfig } from 'payload';

import { type ApiKeySignIn, authorizeMcp } from './access.js';
import { bindBlockTools } from './blocks/tools.js';
import type { AUTH_TOOLS, COLLECTION_TOOLS, McpTool } from './tools.js';
import { toPayloadTools } from './tools.js';

export type { BlockToolsOptions } from './blocks/tools.js';
export { blockTools } from './blocks/tools.js';
export type { McpTool } from './tools.js';
export { definePrompt } from '@payloadcms/plugin-mcp';

type PayloadCollectionOptions = NonNullable<NonNullable<MCPPluginConfig['collections']>[string]>;

type PayloadCollectionTools = NonNullable<PayloadCollectionOptions['tools']>;

export type McpCollectionOptions = Omit<PayloadCollectionOptions, 'tools'> & {
  /** Turn off or reword Payload's built-in tools for this collection, or opt in to its auth tools. */
  tools?: {
    [K in keyof typeof COLLECTION_TOOLS | keyof typeof AUTH_TOOLS]?: PayloadCollectionTools[K];
  };
};

export type McpPluginOptions = Pick<
  MCPPluginConfig,
  'disabled' | 'hooks' | 'mcp' | 'prompts' | 'resources'
> & {
  collections?: Record<string, McpCollectionOptions>;
  /**
   * Your OAuth protected resource metadata URL, sent on every 401 as
   * `WWW-Authenticate: Bearer resource_metadata="<url>"` so MCP clients can find your sign-in.
   */
  resourceMetadataURL?: string;
  /** FrogBot tools, piece actions and piece instances to serve, each named by its slug. */
  tools?: readonly McpTool[];
};

const PAYLOAD_MCP_ORDER = 10;

declare module 'frogbot' {
  interface RegisteredPlugins {
    'plugin-mcp': McpPluginOptions;
  }
}

export function mcpPlugin(options: McpPluginOptions = {}): Plugin {
  const { tools = [], resourceMetadataURL, ...rest } = options;
  const payloadTools = toPayloadTools(tools);

  const metadataURL =
    resourceMetadataURL === undefined ? undefined : toResourceMetadataURL(resourceMetadataURL);

  return definePlugin<McpPluginOptions>({
    slug: 'plugin-mcp',
    order: 10,
    plugin: ({ config }) => {
      const apiKeys = findApiKeys(config);

      return {
        ...config,
        _payloadPlugins: [
          ...(config._payloadPlugins ?? []),
          Object.assign(
            (payloadConfig: PayloadConfig) => {
              Object.assign(
                payloadTools,
                toPayloadTools(bindBlockTools(tools, payloadConfig.collections ?? [])),
              );

              return payloadConfig;
            },
            { order: PAYLOAD_MCP_ORDER },
          ),
          payloadMcpPlugin({
            ...rest,
            tools: payloadTools,
            overrideGetAuthorizedMCP: ({ pluginConfig, req }) =>
              authorizeMcp({
                apiKeys,
                pluginConfig,
                req,
                resourceMetadataURL: metadataURL,
              }),
          }),
          Object.assign(withOwnAuthorizeView, { order: PAYLOAD_MCP_ORDER + 1 }),
        ],
        ...(!apiKeys && {
          onInit: [...(config.onInit === undefined ? [] : [config.onInit].flat()), warnNoApiKeys],
        }),
      };
    },
  })(options);
}

function findApiKeys({ collections }: FrogBotConfig): ApiKeySignIn | undefined {
  for (const { slug, auth } of collections) {
    const strategy = typeof auth === 'object' && auth.strategies?.find(isApiKeyStrategy);

    if (strategy) return { collection: slug, strategy };
  }

  return undefined;
}

const warnNoApiKeys: OnInit = (frogbot) => {
  frogbot.logger.warn(
    "[plugin-mcp] apiKeysPlugin() is not in plugins, so MCP clients can sign in only through your app's own auth strategies.",
  );
};

const authorizeView = {
  payload: '@payloadcms/plugin-mcp/rsc#MCPAuthorizeView',
  frogbot: '@frogbotai/plugin-mcp/rsc#MCPAuthorizeView',
};

function withOwnAuthorizeView(payloadConfig: PayloadConfig): PayloadConfig {
  const view = payloadConfig.admin?.components?.views?.mcpAuthorize;

  if (view?.Component === authorizeView.payload) view.Component = authorizeView.frogbot;

  return payloadConfig;
}

function toResourceMetadataURL(value: string): string {
  const url = URL.canParse(value) ? new URL(value) : undefined;

  if (url?.protocol !== 'http:' && url?.protocol !== 'https:') {
    throw new Error('[plugin-mcp] resourceMetadataURL must be an absolute http(s) URL');
  }

  if (/["\\]/.test(url.href)) {
    throw new Error('[plugin-mcp] resourceMetadataURL must not contain " or \\');
  }

  return url.href;
}
