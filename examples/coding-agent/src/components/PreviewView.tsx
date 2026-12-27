'use client';

import './workspace.css';

import { Button } from '@frogbotai/ui';
import {
  ToolCard,
  toolCardStatus,
  type ToolRendererProps,
} from '@frogbotai/ui/chat/tools';
import { useCallback, useEffect, useState } from 'react';

import { call } from './api';

function Panel({ chatId, port }: { chatId: string; port: number }) {
  const [url, setUrl] = useState<string>();
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    try {
      const preview = await call<{ state: string; url: string }>(
        `/workspace/${chatId}/preview?port=${port}`,
      );

      setError(
        preview.state === 'running'
          ? undefined
          : `The VM is ${preview.state}. Ask the agent to start the app again.`,
      );

      setUrl(preview.url);
      setVersion((current) => current + 1);
    } catch (reason) {
      setError((reason as Error).message);
    }
  }, [chatId, port]);

  useEffect(() => void load(), [load]);

  if (error) return <p className="ws__empty">{error}</p>;
  if (!url) return <p className="ws__empty">Opening the preview…</p>;

  return (
    <div className="ws">
      <div className="ws__bar">
        <span className="ws__muted">Port {port} in the VM</span>
        <span className="ws__vm">
          <Button onClick={() => void load()} size="sm" variant="ghost">
            Reload
          </Button>
          <Button asChild size="sm" variant="ghost">
            <a href={url} rel="noreferrer" target="_blank">
              Open in a tab
            </a>
          </Button>
        </span>
      </div>
      <iframe
        className="ws__frame"
        key={version}
        sandbox="allow-scripts allow-forms"
        src={url}
        title={`Port ${port}`}
      />
    </div>
  );
}

export function PreviewView({ openPanel, part, placement }: ToolRendererProps) {
  const output = part.output as { chatId: string; port: number } | undefined;

  if (placement === 'panel') {
    return output ? (
      <Panel {...output} />
    ) : (
      <p className="ws__empty">{part.errorText ?? 'Starting the preview…'}</p>
    );
  }

  return (
    <ToolCard
      footer={
        output &&
        openPanel && (
          <Button onClick={openPanel} size="sm" variant="outline">
            Open preview
          </Button>
        )
      }
      icon="eye"
      status={toolCardStatus(part)}
      subtitle={output && `Port ${output.port}`}
      title="Preview"
    >
      {part.errorText}
    </ToolCard>
  );
}
