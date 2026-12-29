import { CliError } from '../json.js';

/** What a `DeployError` adds to the `--json` result besides its message. */
export type DeployErrorDetails = {
  /** Stable, for scripts reading `--json`: `COMMAND_FAILED`, `DOJO_UNREACHABLE`, `SIGN_IN_REQUIRED`, or Dojo's own `payment_required`. */
  code?: string;
  /** More fields for `--json`, such as `status`, `url`, `deploymentId`, or the `needs` and `link` of a step a person has to take. */
  fields?: Record<string, unknown>;
  cause?: unknown;
};

/** A known deploy stop: printed as one `[frogbot]` line, exiting with `exitCode`. A target may use its own exit codes above 2. */
export class DeployError extends CliError {
  fields: Record<string, unknown>;

  constructor(message: string, exitCode = 1, { fields = {}, ...details }: DeployErrorDetails = {}) {
    super(message, { ...details, exitCode });
    this.name = 'DeployError';
    this.fields = fields;
  }
}
