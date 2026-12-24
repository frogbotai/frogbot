import { bash, bashKill, bashOutput } from './bash.js';
import { edit } from './edit.js';
import { type CodingToolOptions, toolOptions } from './options.js';
import { read } from './read.js';
import { glob, grep } from './search.js';
import { write } from './write.js';

export type { BashBackground, BashEnd, BashOutputResult, BashResult } from './bash.js';
export { bash, bashKill, bashOutput } from './bash.js';
export type { EditResult } from './edit.js';
export { edit } from './edit.js';
export type { CodingToolOptions } from './options.js';
export type { ReadDirectory, ReadMedia, ReadResult, ReadText } from './read.js';
export { read } from './read.js';
export type { GlobResult, GrepMatch, GrepResult } from './search.js';
export { glob, grep } from './search.js';
export type { WriteResult } from './write.js';
export { write } from './write.js';

/**
 * The coding tools, which work in the chat's VM: `bash`, `bash_output`, `bash_kill`, `read`, `write`, `edit`,
 * `glob` and `grep`. The first call finds the chat's VM, or creates and starts one owned by the run's user; every
 * call runs with the run's access. `approval` and `access` apply to each tool, and nothing asks by default. For one
 * tool, call its own function, such as `bash` or `edit`.
 */
export function codingTools(options: CodingToolOptions = {}) {
  toolOptions('codingTools', options);

  return [
    bash(options),
    bashOutput(options),
    bashKill(options),
    read(options),
    write(options),
    edit(options),
    glob(options),
    grep(options),
  ] as const;
}
