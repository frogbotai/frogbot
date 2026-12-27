import { posix } from 'node:path';

import type { FakeDisk } from 'frogbot/vm/testing';
import { fakeVMAdapter } from 'frogbot/vm/testing';

export const usersSlug = 'users';

/** Set to make the fake VM answer as if ripgrep weren't installed. */
export const vmState = { noRipgrep: false };

const decoder = new TextDecoder();

function filesUnder(
  disk: FakeDisk,
  root: string,
  show: { git: boolean; hidden: boolean; ignored: boolean },
): string[] {
  const shown = (part: string) => {
    if (part === '.git') return show.git && show.hidden;

    return (show.hidden || !part.startsWith('.')) && (show.ignored || part !== 'node_modules');
  };

  return [...disk.entries]
    .filter(([path, entry]) => entry.type === 'file' && path.startsWith(`${root}/`))
    .map(([path]) => path)
    .filter((path) =>
      path
        .slice(root.length + 1)
        .split('/')
        .every(shown),
    )
    .sort();
}

function optionAfter(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);

  return at === -1 ? undefined : args[at + 1];
}

function globMatches(cwd: string, path: string, glob: string): boolean {
  return glob.includes('/')
    ? posix.matchesGlob(posix.relative(cwd, path), glob)
    : posix.matchesGlob(posix.basename(path), glob);
}

function ripgrep(disk: FakeDisk, cwd: string, args: string[]) {
  const dash = args.indexOf('--');
  const options = args.slice(0, dash);
  const given = args[dash + 1] ?? '.';
  const root = posix.resolve(cwd, given);
  const shown = (path: string) => posix.join(given, posix.relative(root, path));
  const include = options.find(
    (option, index) => options[index - 1] === '--glob' && !option.startsWith('!'),
  );

  const files =
    disk.entries.get(root)?.type === 'file'
      ? [root]
      : filesUnder(disk, root, {
          git: !options.includes('!**/.git/**'),
          hidden: options.includes('--hidden') || (include?.endsWith('*') ?? false),
          ignored: include?.endsWith('*') ?? false,
        }).filter((path) => !include || globMatches(cwd, path, include));

  if (options.includes('--files')) {
    return { stdout: files.map((path) => `${shown(path)}\n`).join(''), code: files.length ? 0 : 1 };
  }

  const pattern = optionAfter(options, '-e') ?? '';
  const flags = options.includes('--ignore-case') ? 'i' : '';
  const regex = options.includes('--fixed-strings')
    ? new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags)
    : new RegExp(pattern, flags);

  const lines: string[] = [];

  for (const path of files) {
    const entry = disk.entries.get(path);

    if (entry?.type !== 'file') continue;

    decoder
      .decode(entry.data)
      .split('\n')
      .forEach((text, index) => {
        if (regex.test(text)) lines.push(`${shown(path)}\0${index + 1}:${text}\n`);
      });
  }

  return { stdout: lines.join(''), code: lines.length ? 0 : 1 };
}

/** The fake VM, with a small ripgrep. Nothing runs on the host. */
export const vm = fakeVMAdapter({
  capabilities: { watch: false },
  handler: ({ argv, cwd, disk }) => {
    if (argv[0] !== 'sh' || argv[3] !== 'rg') return undefined;

    if (vmState.noRipgrep) return { code: 127 };

    return ripgrep(disk, posix.resolve(cwd, argv[4] ?? '.'), argv.slice(5));
  },
});
