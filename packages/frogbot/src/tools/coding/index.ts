import { bash, bashKill, bashOutput } from './bash.js';
import { type CodingToolOptions, toolOptions } from './options.js';

export type { BashBackground, BashEnd, BashOutputResult, BashResult } from './bash.js';
export { bash, bashKill, bashOutput } from './bash.js';
export type { CodingToolOptions } from './options.js';

/**
 * The coding tools, which work in the chat's VM: `bash`, `bash_output` and `bash_kill`. The first call finds the
 * chat's VM, or creates and starts one owned by the run's user; every call runs with the run's access. `approval`
 * and `access` apply to each tool, and nothing asks by default. For one tool, call its own function, such as `bash`.
 */
export function codingTools(options: CodingToolOptions = {}) {
  toolOptions('codingTools', options);

  return [bash(options), bashOutput(options), bashKill(options)] as const;
}
