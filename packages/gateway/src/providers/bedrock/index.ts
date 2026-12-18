import {
  type AmazonBedrockProvider,
  type AmazonBedrockProviderSettings,
  createAmazonBedrock,
} from '@ai-sdk/amazon-bedrock';
import { type BedrockMantleProvider, createBedrockMantle } from '@ai-sdk/amazon-bedrock/mantle';
import { NoSuchModelError } from '@ai-sdk/provider';

import { readEnv } from '../../shared/runtimeDetection.js';
import { DEFAULT_MODEL_CATALOG } from '../catalog.data.js';
import type { ProviderDefinition } from '../types.js';
import { bedrockTokenCounter } from './countTokens.js';
import { BedrockTranscribeModel } from './transcribe/index.js';
import type { TranscribeCredentials } from './transcribe/sign.js';

export type BedrockConfig = Omit<AmazonBedrockProviderSettings, 'fetch' | 'generateId'> & {
  /** Amazon Transcribe custom vocabulary for `bedrock/transcribe`, made in this AWS account and region. */
  vocabularyName?: string;
};

function hasExplicitBedrockAuth(cfg: BedrockConfig): boolean {
  return !!(
    cfg.apiKey ||
    readEnv('AWS_BEARER_TOKEN_BEDROCK') ||
    cfg.credentialProvider ||
    (cfg.accessKeyId && cfg.secretAccessKey) ||
    (readEnv('AWS_ACCESS_KEY_ID') && readEnv('AWS_SECRET_ACCESS_KEY'))
  );
}

async function transcribeCredentials(
  settings: AmazonBedrockProviderSettings,
): Promise<TranscribeCredentials> {
  if (settings.credentialProvider) return settings.credentialProvider();

  const explicitKeys = settings.accessKeyId != null && settings.secretAccessKey != null;
  const accessKeyId = settings.accessKeyId ?? readEnv('AWS_ACCESS_KEY_ID');
  const secretAccessKey = settings.secretAccessKey ?? readEnv('AWS_SECRET_ACCESS_KEY');
  if (accessKeyId && secretAccessKey) {
    const sessionToken = explicitKeys
      ? settings.sessionToken
      : (settings.sessionToken ?? readEnv('AWS_SESSION_TOKEN'));

    return { accessKeyId, secretAccessKey, ...(sessionToken && { sessionToken }) };
  }

  throw new Error(
    'bedrock/transcribe signs with AWS access keys or a credentialProvider; a Bedrock API key alone cannot sign it.',
  );
}

export const bedrockProvider: ProviderDefinition<'bedrock', BedrockConfig, AmazonBedrockProvider> =
  {
    name: 'bedrock',
    envVars: [
      'AWS_BEARER_TOKEN_BEDROCK',
      'AWS_ACCESS_KEY_ID',
      'AWS_SECRET_ACCESS_KEY',
      'AWS_REGION',
      'AWS_SESSION_TOKEN',
      'AWS_PROFILE',
      'AWS_ROLE_ARN',
      'AWS_WEB_IDENTITY_TOKEN_FILE',
    ],
    fromEnv: (env) => {
      if (env.AWS_BEARER_TOKEN_BEDROCK) {
        return {
          apiKey: env.AWS_BEARER_TOKEN_BEDROCK,
          region: env.AWS_REGION ?? 'us-east-1',
        };
      }

      const accessKeyId = env.AWS_ACCESS_KEY_ID;
      const secretAccessKey = env.AWS_SECRET_ACCESS_KEY;
      const region = env.AWS_REGION;

      if (accessKeyId && secretAccessKey && region) {
        return {
          accessKeyId,
          secretAccessKey,
          region,
          ...(env.AWS_SESSION_TOKEN && { sessionToken: env.AWS_SESSION_TOKEN }),
        };
      }

      if (env.AWS_PROFILE || (env.AWS_ROLE_ARN && env.AWS_WEB_IDENTITY_TOKEN_FILE)) {
        return { region: env.AWS_REGION ?? 'us-east-1' };
      }

      return undefined;
    },
    build: ({ vocabularyName, ...cfg }) => {
      let chain: AmazonBedrockProviderSettings['credentialProvider'];
      const settings = hasExplicitBedrockAuth(cfg)
        ? cfg
        : {
            ...cfg,
            credentialProvider: async () => {
              if (!chain) {
                const packageName = ['@aws-sdk', 'credential-providers'].join('/');
                const module = (await import(
                  /* webpackIgnore: true */ /* turbopackIgnore: true */ packageName
                ).catch((error: unknown) => {
                  const message = error instanceof Error ? error.message : String(error);
                  throw new Error(
                    `Bedrock default credential resolution requires the optional @aws-sdk/credential-providers peer dependency: ${message}`,
                  );
                })) as {
                  fromNodeProviderChain: () => NonNullable<
                    AmazonBedrockProviderSettings['credentialProvider']
                  >;
                };

                chain = module.fromNodeProviderChain();
              }

              return chain();
            },
          };

      const standard = createAmazonBedrock(settings);
      const mantleProviders = new Map<string, BedrockMantleProvider>();
      const languageModel: AmazonBedrockProvider['languageModel'] = (modelId) => {
        const sdk = DEFAULT_MODEL_CATALOG.get(`bedrock/${modelId}`)?.sdk;
        if (sdk?.npm !== '@ai-sdk/amazon-bedrock/mantle') {
          return standard.languageModel(modelId);
        }

        const baseURL = sdk.api?.replace('${AWS_REGION}', settings.region ?? 'us-east-1');
        const key = baseURL ?? '';
        let mantle = mantleProviders.get(key);
        if (!mantle) {
          mantle = createBedrockMantle({ ...settings, baseURL });
          mantleProviders.set(key, mantle);
        }

        return sdk.shape === 'chat' ? mantle.chat(modelId) : mantle.responses(modelId);
      };

      const provider = ((modelId: string) => languageModel(modelId)) as AmazonBedrockProvider;

      const countTokens = bedrockTokenCounter({
        settings,
        languageModel: (modelId) => standard.languageModel(modelId),
      });

      const transcribe = new BedrockTranscribeModel({
        region: settings.region ?? readEnv('AWS_REGION') ?? 'us-east-1',
        credentials: () => transcribeCredentials(settings),
        vocabularyName,
      });

      const transcriptionModel = (modelId: string) => {
        if (modelId !== transcribe.modelId) {
          throw new NoSuchModelError({ modelId, modelType: 'transcriptionModel' });
        }

        return transcribe;
      };

      return Object.assign(provider, standard, { languageModel, countTokens, transcriptionModel });
    },
  };
