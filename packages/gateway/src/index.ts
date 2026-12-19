export type { GatewayConfig } from './config/schema.js';
export { defineConfig } from './config/schema.js';
export type {
  Gateway,
  GatewayHandler,
  GatewayOperation,
  GatewayOperationOptions,
} from './gateway.js';
export { createGateway } from './gateway.js';
export type {
  AfterErrorHook,
  AfterOperationHook,
  AfterUpstreamHook,
  BeforeOperationHook,
  BeforeUpstreamHook,
  HookOperation,
  HookPhase,
  Hooks,
  HookUsage,
} from './hooks.js';
export type {
  CallCredential,
  CallCredentialResult,
  CallCredentialVia,
} from './providers/callCredential.js';
export { usedCallCredential } from './providers/callCredential.js';
export { DEFAULT_MODEL_CATALOG } from './providers/catalog.data.js';
export type {
  Modality,
  ModelCapabilities,
  ModelCatalog,
  ModelCatalogEntry,
  ModelContext,
  ModelCost,
  ModelReasoningOption,
  Operation,
} from './providers/catalog.js';
export { calculateCostUSD } from './providers/catalog.js';
export { calculateModelCostUSD } from './providers/cost.js';
export type { ModelAliases, ResolveModelAliasArgs } from './providers/modelAlias.js';
export { resolveModelAlias } from './providers/modelAlias.js';
export type {
  ReasoningVariant,
  ResolveDefaultReasoningArgs,
  ResolveReasoningVariantsArgs,
} from './providers/reasoning.js';
export { resolveDefaultReasoning, resolveReasoningVariants } from './providers/reasoning.js';
export {
  canonicalizeModelId,
  providerCredentialEnvVars,
  providerKeyEnvVar,
} from './providers/registry.js';
export type { ToTranscriptionLanguageOptionsArgs } from './routes/transcriptions/translators/index.js';
export { toTranscriptionLanguageOptions } from './routes/transcriptions/translators/index.js';
