import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { isFrogBotError } from '../../../packages/frogbot/src/errors/isFrogBotError.js';
import type { VMFiles, VMFileStat } from '../../../packages/frogbot/src/exports/vm.js';
import { FILE_SCRIPTS } from '../../../packages/vm-smolvm/src/files.js';

/** The part of a fake machine the file routes and file scripts use. */
export type FileMachine = { state: string; files: Required<VMFiles> };

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function sendJSON(res: ServerResponse, status: number, body?: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(body === undefined ? undefined : JSON.stringify(body));
}

export async function bodyOf(req: IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = [];

  for await (const part of req) parts.push(part as Buffer);

  return Buffer.concat(parts);
}

function described(stat: VMFileStat): string {
  if (stat.type === 'directory') return 'directory';
  if (stat.type === 'symlink') return 'symbolic link';

  return stat.size ? 'regular file' : 'regular empty file';
}

function statLine(stat: VMFileStat): string {
  return `${described(stat)}|${stat.size}|${Math.floor(stat.mtimeMs / 1_000)}`;
}

/** A smolvm `serve` stand-in: the routes `@frogbotai/vm-smolvm` uses, with machines kept in memory. */

export async function fileScript(machine: FileMachine, argv: string[]) {
  const op = Object.entries(FILE_SCRIPTS).find(([, script]) => script === argv[2])?.[0];
  const [path = '', to = '', hash = ''] = argv.slice(4);
  const ok = (stdout: string) => ({ exitCode: 0, stdout, stderr: '' });

  if (argv[0] !== 'sh' || argv[1] !== '-c' || !op) {
    throw new HttpError(400, 'BAD_REQUEST', 'the fake smolvm runs file scripts only on /exec');
  }

  try {
    switch (op) {
      case 'stat': {
        const stat = await machine.files.stat({ path });

        return stat ? ok(`${statLine(stat)}\0`) : { exitCode: 3, stdout: '', stderr: '' };
      }

      case 'list': {
        const entries = await machine.files.list({ path });

        return ok(entries.map((entry) => `${statLine(entry)}\0${entry.name}\0\0`).join(''));
      }

      case 'swap': {
        const stat = await machine.files.stat({ path });
        const data =
          stat?.type === 'file'
            ? await new Response((await machine.files.read({ path })).body).arrayBuffer()
            : undefined;

        const exitCode = !stat
          ? 3
          : stat.type === 'directory'
            ? 5
            : createHash('sha256').update(new Uint8Array(data!)).digest('hex') !== hash
              ? 7
              : 0;

        if (exitCode) {
          await machine.files.remove({ path: to });

          return { exitCode, stdout: '', stderr: '' };
        }

        await machine.files.move({ from: to, to: path });

        return ok('');
      }

      case 'remove':
        await machine.files.remove({ path });

        return ok('');
      case 'move':
        await machine.files.move({ from: path, to });

        return ok('');
      default:
        await machine.files.mkdir({ path });

        return ok('');
    }
  } catch (error) {
    if (isFrogBotError(error, 'vm.not-found')) return { exitCode: 3, stdout: '', stderr: '' };
    if (isFrogBotError(error, 'vm.not-a-directory')) {
      return { exitCode: 4, stdout: '', stderr: '' };
    }

    if (isFrogBotError(error, 'vm.is-a-directory')) {
      return { exitCode: 5, stdout: '', stderr: '' };
    }

    if (isFrogBotError(error, 'vm.invalid')) return { exitCode: 8, stdout: '', stderr: '' };

    throw error;
  }
}

export async function fileRoute(
  machine: FileMachine,
  method: string,
  path: string,
  req: IncomingMessage,
  res: ServerResponse,
) {
  if (machine.state !== 'running') machine.state = 'running';

  try {
    if (method === 'PUT') {
      const mode = new URL(req.url ?? '/', 'http://x').searchParams.get('mode');
      const data = new Uint8Array(await bodyOf(req));

      await machine.files.write({
        path,
        body: data,
        ...(mode ? { mode: parseInt(mode, 8) } : {}),
      });

      return sendJSON(res, 200, { path, size: data.byteLength });
    }

    const stat = await machine.files.stat({ path });

    if (stat?.type === 'directory') {
      const entries = await machine.files.list({ path });

      return sendJSON(res, 200, {
        entries: entries.map(({ name, size, type }) => ({ name, kind: type, size })),
      });
    }

    const data = await new Response((await machine.files.read({ path })).body).arrayBuffer();

    res.writeHead(200, { 'content-type': 'application/octet-stream' });
    res.end(Buffer.from(data));
  } catch (error) {
    if (isFrogBotError(error, 'vm.not-found')) {
      throw new HttpError(404, 'NOT_FOUND', `'${path}' not found`);
    }

    throw new HttpError(500, 'INTERNAL', String(error));
  }
}
