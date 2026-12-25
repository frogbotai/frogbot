import { commandUsage } from './help.js';
import { usageError } from './json.js';
import { isAlive, listRegistrations, type Registration } from './service/registration.js';
import { leftServer } from './service/stop.js';

function uptime(since: string, now: number): string {
  const seconds = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));

  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86_400) {
    return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
  }

  return `${Math.floor(seconds / 86_400)}d ${Math.floor((seconds % 86_400) / 3600)}h`;
}

function stoppedState(registration: Registration): string {
  const left = leftServer(registration.serverPid, registration.dir);

  return left ? `stopped (server left running, pid ${left})` : 'stopped';
}

export type AppStatus = Pick<Registration, 'url' | 'mode' | 'advisory' | 'lastError'> & {
  folder: string;
  state: string;
  uptime?: string;
};

/** What `frogbot status` says about one registered app; one whose supervisor is gone is `stopped`. */
export function appStatus(registration: Registration, now = Date.now()): AppStatus {
  const alive = isAlive(registration.pid);
  const errorLines = registration.lastError?.split('\n').filter((line) => line.trim());

  return {
    folder: registration.dir,
    url: registration.url,
    mode: registration.mode,
    state: alive ? registration.state : stoppedState(registration),
    uptime: alive ? uptime(registration.startedAt, now) : undefined,
    lastError: errorLines?.at(-1),
    advisory: alive ? registration.advisory : undefined,
  };
}

function formatTable(rows: string[][]): string {
  const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => row[column].length)));

  return rows
    .map((row) =>
      row
        .map((cell, column) => (column === row.length - 1 ? cell : cell.padEnd(widths[column])))
        .join('  ')
        .trimEnd(),
    )
    .join('\n');
}

/** `frogbot status`: prints a table of every app `up` started, and resolves to them for `--json`. */
export function status(args: string[] = []): { apps: AppStatus[] } {
  if (args.length) throw usageError(commandUsage('status'));

  const apps = listRegistrations().map((registration) => appStatus(registration));

  if (!apps.length) {
    console.log('[frogbot] no apps are up; start one with `frogbot up` in its folder');

    return { apps };
  }

  const rows = apps.map((app) => [
    app.folder,
    app.url,
    app.mode,
    app.state,
    app.uptime ?? '-',
    app.lastError ?? '',
  ]);

  console.log(formatTable([['FOLDER', 'URL', 'MODE', 'STATE', 'UPTIME', 'LAST ERROR'], ...rows]));

  for (const { folder, advisory } of apps) {
    if (advisory) console.log(`[frogbot] ${folder}: ${advisory}`);
  }

  return { apps };
}
