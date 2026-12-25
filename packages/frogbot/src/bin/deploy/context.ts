import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { DeployError } from './error.js';
import type { DeployContext } from './types.js';

const quote = (arg: string) =>
  /^[\w@%+=:,./•-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`;

const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

function masked(text: string, mask: string[]): string {
  const secrets = mask.filter(Boolean).sort((a, b) => b.length - a.length);

  return secrets.length > 0
    ? text.replace(new RegExp(secrets.map(escaped).join('|'), 'g'), '••••')
    : text;
}

function showCommand(command: string, args: string[], mask: string[] = []): string {
  return [command, ...args.map((arg) => masked(arg, mask))].map(quote).join(' ');
}

const tailLines = 10;

/**
 * What a target receives: every command and file it writes is added to `steps`, and with `--dry-run`
 * only printed.
 */
export function createDeployContext({
  io,
  root,
  config,
  flags,
  args,
  env,
  steps,
}: Omit<DeployContext, 'log' | 'run' | 'writeFile'> & { steps: string[] }): DeployContext {
  const out = flags.json ? io.stderr : io.stdout;
  const log = (line: string) => out.write(`${line}\n`);

  return {
    root,
    config,
    flags,
    args,
    env,
    io: { ...io, isTTY: flags.interactive },
    log,
    run: async (command, commandArgs, { mask, quiet, ...options } = {}) => {
      const shown = showCommand(command, commandArgs, mask);

      if (flags.dryRun) {
        steps.push(`$ ${shown}`);
        log(`[dry-run] $ ${shown}`);

        return { code: 0, stdout: '', stderr: '' };
      }

      log(`$ ${shown}`);

      const result = await io.exec(command, commandArgs, {
        cwd: root,
        onOutput: quiet ? undefined : (text) => out.write(text),
        ...options,
      });

      if (result.code !== 0) {
        const tail = masked(result.stderr, mask ?? [])
          .trim()
          .split('\n')
          .slice(-tailLines)
          .join('\n');

        throw new DeployError(
          `\`${shown}\` failed (exit ${result.code}).${quiet && tail ? `\n${tail}` : ''}`,
          1,
          { code: 'COMMAND_FAILED', fields: { command: shown, ...(tail && { stderr: tail }) } },
        );
      }

      steps.push(`$ ${shown}`);

      return result;
    },
    writeFile: async (path, contents) => {
      if (flags.dryRun) {
        steps.push(`write ${path}`);
        log(`[dry-run] write ${path}`);

        return;
      }

      await writeFile(join(root, path), contents);
      steps.push(`write ${path}`);
      log(`[frogbot] Wrote ${path}.`);
    },
  };
}
