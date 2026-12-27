'use client';

import './workspace.css';

import { Button, Popover, PopoverContent, PopoverTrigger } from '@frogbotai/ui';
import { usePathname } from 'next/navigation';
import { useState } from 'react';

import { call, usePolled } from './api';

type Status = {
  vm: {
    environment?: string;
    size?: { cpus?: number; memoryMb?: number };
    state: string;
    stateReason?: string;
  } | null;
};

/** The open chat's VM in the top bar: its state and size, and a button to stop or start it. */
export function VMStatus() {
  const chatId = /\/agents\/[^/]+\/([^/]+)/.exec(usePathname())?.[1];
  const { data, reload } = usePolled<Status>(
    chatId && `/workspace/${chatId}`,
    3000,
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const vm = data?.vm;

  if (!vm) return null;

  const action = vm.state === 'running' ? 'stop' : 'start';

  async function change() {
    setBusy(true);
    setError(undefined);

    try {
      await call(`/workspace/${chatId}/${action}`, 'POST');
    } catch (reason) {
      setError((reason as Error).message);
    }

    await reload();
    setBusy(false);
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline">
          <span className="ws__vm">
            <span className="ws__dot" data-state={vm.state} />
            VM {vm.state}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end">
        <dl className="ws__details">
          <dt>Environment</dt>
          <dd>{vm.environment}</dd>
          <dt>Size</dt>
          <dd>
            {vm.size?.cpus} CPU, {(vm.size?.memoryMb ?? 0) / 1024} GB
          </dd>
        </dl>
        {(error ?? vm.stateReason) && (
          <p className="ws__removed">{error ?? vm.stateReason}</p>
        )}
        <Button
          disabled={busy}
          onClick={() => void change()}
          size="sm"
          variant="outline"
        >
          {action === 'stop' ? 'Stop VM' : 'Start VM'}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
