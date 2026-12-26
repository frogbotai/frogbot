import type { FrogBotRequest } from '../types/request.js';
import { findUnsaved, updateRecord } from './records.js';
import type { UnsavedWork, VM } from './types.js';

const CHECK_TIMEOUT_MS = 10_000;

/**
 * Prints `<files> <commits>` for the Git repositories under the current folder, with the ones inside another repository
 * even when it ignores them. A file outside every repository counts as uncommitted, and a stash counts as a commit. It
 * exits non-zero when anything can't be read.
 */
export const UNSAVED_WORK_SCRIPT = `
{
  find . -name node_modules -prune -o -name .git -prune -print &&
    find . -name node_modules -prune -o -type d -exec test -e '{}/.git' \\; -prune -o -type f -print &&
    echo /
} | {
  files=0
  commits=0
  counted=//
  complete=
  while IFS= read -r path; do
    case $path in
      /) complete=1 ;;
      */.git)
        repo=\${path%/.git}
        changed=$(git --no-optional-locks -C "$repo" status --porcelain -uall --ignore-submodules=dirty) || exit 1
        if [ -n "$changed" ]; then
          own=$(printf '%s\\n' "$changed" | grep -vc '/"\\{0,1\\}$')
          files=$((files + \${own:?}))
        fi
        store=$(cd "$repo" && cd "$(git rev-parse --git-common-dir)" && pwd -P) || exit 1
        case $counted in *"//$store//"*) continue ;; esac
        counted=$counted$store//
        ahead=$(git -C "$repo" rev-list --count --exclude='refs/tags/*' --exclude=refs/stash --all --not --remotes) || exit 1
        stashes=$(git -C "$repo" stash list) || exit 1
        [ -z "$stashes" ] || ahead=$((ahead + $(printf '%s\\n' "$stashes" | wc -l)))
        commits=$((commits + ahead))
        ;;
      *) files=$((files + 1)) ;;
    esac
  done
  [ "$complete" ] || exit 1
  echo "$files $commits"
}`;

async function checkRunning(req: FrogBotRequest, id: string): Promise<UnsavedWork | null> {
  const decoder = new TextDecoder();
  let output = '';

  try {
    const events = req.frogbot.vm.exec.run({
      req,
      id,
      command: ['sh', '-c', UNSAVED_WORK_SCRIPT],
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });

    for await (const event of events) {
      if (event.type === 'exit' && event.code !== 0) return null;

      if (event.type === 'output' && event.stream === 'stdout') {
        output += decoder.decode(event.data, { stream: true });
      }
    }
  } catch (error) {
    req.frogbot.logger.warn(
      `[frogbot] Couldn't check VM '${id}' for unsaved work: ${error instanceof Error ? error.message : String(error)}`,
    );

    return null;
  }

  const [, files, commits] = /^(\d+) (\d+)\s*$/.exec(output) ?? [];

  return files && commits ? { files: Number(files), commits: Number(commits) } : null;
}

/**
 * What deleting the VM would lose, or `null` when that can't be told. A running VM is asked. One that is off answers
 * what `stopKeepingWork` found, and is never started for this.
 */
export async function unsavedWork(req: FrogBotRequest, vm: VM): Promise<UnsavedWork | null> {
  return vm.state === 'running' ? checkRunning(req, vm.id) : findUnsaved(req, vm.id);
}

async function wake(req: FrogBotRequest, id: string): Promise<boolean> {
  try {
    await req.frogbot.vm.start({ req, id });

    return true;
  } catch (error) {
    req.frogbot.logger.warn(
      `[frogbot] Couldn't wake paused VM '${id}' to check it for unsaved work: ${error instanceof Error ? error.message : String(error)}`,
    );

    return false;
  }
}

/**
 * Stops a running or paused VM, first noting what deleting it would lose, for `unsavedWork` to answer while it is off.
 * A paused one is resumed for that.
 */
export async function stopKeepingWork(req: FrogBotRequest, vm: VM): Promise<void> {
  const awake = vm.state === 'running' || (await wake(req, vm.id));
  const unsaved = awake ? await checkRunning(req, vm.id) : null;

  await req.frogbot.vm.stop({ req, id: vm.id });
  await updateRecord(req, vm.id, { unsaved });
}
