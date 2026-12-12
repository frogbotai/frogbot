export type ProviderCredentialForm = Readonly<Record<string, string | null>>;

export interface ProviderDefinition<TName extends string, TConfig, TInstance> {
  /** Stable identifier; doubles as the registry key and the `provider/model` ID prefix. */
  readonly name: TName;
  /**
   * Env vars this provider reads. The FIRST entry is the credential gate —
   * its presence is what enables the provider in CLI env-discovery. Remaining
   * entries are optional overrides. Listed for documentation, `--help` output,
   * and the missing-key error message.
   */
  readonly envVars: readonly string[];
  /**
   * Credential forms the startup check accepts; any one complete form passes.
   * Each form maps a config key to the env var the SDK falls back to when
   * that key is omitted, or `null` when the SDK reads no env var for it.
   * Validated at `createGateway` time (see `parseGatewayConfig`) so a typo in
   * a JSON/layered config produces a friendly error at startup instead of a
   * confusing SDK env-var error at first request. Omit for providers whose
   * credentials come from a structural/SigV4/ADC config (bedrock, azure,
   * vertex, anthropic-aws). Instance-passthrough configs bypass this check.
   */
  readonly credentials?: readonly ProviderCredentialForm[];
  /**
   * Translate environment variables into a provider config. Returns `undefined`
   * when the credential gate (`envVars[0]`) is absent — signals the CLI to
   * skip this provider rather than throw. Pure function: no I/O, no globals
   * beyond the passed-in `env`.
   */
  fromEnv: (env: NodeJS.ProcessEnv) => TConfig | undefined;
  /** Construct the AI SDK provider instance from a validated config. */
  build: (cfg: TConfig) => TInstance;
}

/**
 * Checks an options fragment's keys against an SDK option type without narrowing its values,
 * for values the caller sends that the SDK types as a closed set (embedding dimensions).
 */
export type OptionKeys<T> = { [K in keyof T]?: unknown };
