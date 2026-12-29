import { isRecord } from '../../utilities/isRecord.js';
import { assertToolApproval, type ToolApprovalOption } from '../approval.js';
import type { ToolAccess } from '../types.js';

const CODING = Symbol.for('frogbot.codingTool');

/** Whether a tool is one of the coding tools, which work in the chat's VM. */
export function isCodingTool(tool: object): boolean {
  return (tool as { [CODING]?: true })[CODING] === true;
}

/** What every coding tool takes. Nothing asks a person by default. */
export type CodingToolOptions = {
  /**
   * Whether a person approves each call, such as asking before any call on a `.env` file but `.env.example`:
   * `({ input }) => (/(^|\/)\.env(\.(?!example$)[^/]+)?$/.test((input as { path?: string }).path ?? '') ? 'ask' : false)`.
   * `bash`, `bash_output` and `bash_kill` have no `path`.
   * @default false
   */
  approval?: ToolApprovalOption;
  /** Whether the run's user is offered the tool. */
  access?: ToolAccess;
};

/** Checks a coding tool's options and returns the ones it sets on the tool. */
export function toolOptions(
  name: string,
  options: unknown,
): { approval: ToolApprovalOption; access?: ToolAccess; [CODING]: true } {
  const fail = (message: string): never => {
    throw new Error(`[frogbot] ${name}: ${message}`);
  };

  if (!isRecord(options)) return fail('options must be an object.');

  for (const [key, value] of Object.entries(options)) {
    if (value !== undefined && key !== 'approval' && key !== 'access') {
      fail(`unknown option \`${key}\`.`);
    }
  }

  assertToolApproval(options.approval, `${name}:`);

  if (options.access !== undefined && typeof options.access !== 'function') {
    fail('`access` must be a function.');
  }

  const { approval = false, access } = options as CodingToolOptions;

  return { approval, ...(access ? { access } : {}), [CODING]: true };
}
