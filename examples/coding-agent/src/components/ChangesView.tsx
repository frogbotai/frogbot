'use client';

import './workspace.css';

import { Button } from '@frogbotai/ui';
import {
  ToolCard,
  toolCardStatus,
  type ToolRendererProps,
} from '@frogbotai/ui/chat/tools';

import type { Changes } from '../workspace/changes';
import { usePolled } from './api';

const kinds: Record<string, string> = {
  '+': 'ws__added',
  '-': 'ws__removed',
  '@': 'ws__hunk',
};

function Panel({ chatId }: { chatId: string }) {
  const { data, error, reload } = usePolled<
    Partial<Changes> & { state: string }
  >(`/workspace/${chatId}/changes`, 5000);

  if (!data) {
    return <p className="ws__empty">{error ?? 'Reading the changes…'}</p>;
  }

  if (!data.files) {
    return (
      <p className="ws__empty">
        The VM is {data.state}. Start it from the VM button at the top to see
        its changes.
      </p>
    );
  }

  const total = (key: 'added' | 'removed') =>
    data.files!.reduce((sum, file) => sum + file[key], 0);

  return (
    <div className="ws">
      <div className="ws__bar">
        <strong>{data.branch}</strong>
        <span className="ws__added">+{total('added')}</span>
        <span className="ws__removed">−{total('removed')}</span>
        <Button onClick={() => void reload()} size="sm" variant="ghost">
          Refresh
        </Button>
      </div>
      {data.files.length === 0 ? (
        <p className="ws__empty">No changes yet.</p>
      ) : (
        <div className="ws__files">
          {data.files.map((file) => (
            <details className="ws__file" key={file.path} open>
              <summary>
                <span>{file.path}</span>
                <span className="ws__added">+{file.added}</span>
                <span className="ws__removed">−{file.removed}</span>
              </summary>
              <pre className="ws__diff">
                <code>
                  {file.diff.split('\n').map((line, index) => (
                    <span className={kinds[line[0] ?? '']} key={index}>
                      {line || ' '}
                    </span>
                  ))}
                </code>
              </pre>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}

export function ChangesView({ openPanel, part, placement }: ToolRendererProps) {
  const output = part.output as { chatId: string; files: string[] } | undefined;

  if (placement === 'panel') {
    return output ? (
      <Panel chatId={output.chatId} />
    ) : (
      <p className="ws__empty">{part.errorText ?? 'Reading the changes…'}</p>
    );
  }

  return (
    <ToolCard
      footer={
        output &&
        openPanel && (
          <Button onClick={openPanel} size="sm" variant="outline">
            Open changes
          </Button>
        )
      }
      icon="pencil"
      status={toolCardStatus(part)}
      subtitle={output?.files.join(', ')}
      title={
        output
          ? `Changed ${output.files.length} ${output.files.length === 1 ? 'file' : 'files'}`
          : 'Changes'
      }
    >
      {part.errorText}
    </ToolCard>
  );
}
