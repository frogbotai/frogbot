import type { ChatVMWork } from './adapter.js';

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

function nameOf({ vm }: ChatVMWork): string {
  if (/^(workspace|saved):/.test(vm.environment ?? '')) return 'its VM';

  return vm.environment ? `its VM “${vm.environment}”` : 'its VM';
}

function sentence(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

/** Whether deleting the VM loses work, or might, because the VM couldn't be checked. */
export function losesWork({ work }: ChatVMWork): boolean {
  return !work || work.files > 0 || work.commits > 0;
}

export function workCounts(work: NonNullable<ChatVMWork['work']>) {
  return [
    work.files > 0 ? counted(work.files, 'uncommitted file') : '',
    work.commits > 0 ? counted(work.commits, 'unpushed commit') : '',
  ]
    .filter(Boolean)
    .join(' and ');
}

/** What permanently deleting a chat does to one of its VMs, as a sentence or two for the person deleting it. */
export function describeVMWork(entry: ChatVMWork): string {
  const { work } = entry;
  const name = nameOf(entry);

  if (!work) {
    return `We couldn't check ${name} for uncommitted files or unpushed commits. Any it has will be deleted too. To check first, restore the chat if it's in the trash, then ask its agent what isn't pushed.`;
  }

  const lost = workCounts(work);

  if (lost.length === 0) {
    return `${sentence(name)} will be deleted too. It has no uncommitted files or unpushed commits.`;
  }

  return `${sentence(name)} has ${lost}. ${work.files + work.commits === 1 ? 'It' : 'They'} will be deleted too.`;
}
