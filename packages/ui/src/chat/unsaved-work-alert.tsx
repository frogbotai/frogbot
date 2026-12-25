import { Alert, AlertDescription } from '../components/alert.js';
import type { ChatVMWork } from './adapter.js';
import { describeVMWork, losesWork } from './unsaved-work.js';

/** What permanently deleting one or more chats does to their VMs, or that it couldn't be checked. */
export function UnsavedWorkAlert({ vms }: { vms: ChatVMWork[] | 'failed' }) {
  if (vms === 'failed') {
    return (
      <Alert variant="warning">
        <AlertDescription>
          We couldn’t check for uncommitted files or unpushed commits. Any in a chat’s VM will be
          deleted too.
        </AlertDescription>
      </Alert>
    );
  }

  if (vms.length === 0) return null;

  const severalChats = new Set(vms.map(({ chat }) => chat.id)).size > 1;
  const losing = vms.filter(losesWork);

  if (severalChats && losing.length === 0) {
    return (
      <Alert>
        <AlertDescription>
          Their VMs will be deleted too. They have no uncommitted files or unpushed commits.
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <Alert className="fb-unsaved-work" variant={losing.length > 0 ? 'warning' : 'default'}>
      <AlertDescription>
        {(severalChats ? losing : vms).map((entry) => (
          <p key={entry.vm.id}>
            {severalChats && <strong>{entry.chat.title || 'Untitled'}: </strong>}
            {describeVMWork(entry)}
          </p>
        ))}
      </AlertDescription>
    </Alert>
  );
}
