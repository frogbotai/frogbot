'use client';

import type { ChatMode } from '@frogbotai/protocol';
import { useState } from 'react';

import { Button } from '../components/button.js';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/dropdown-menu.js';
import CheckIcon from '../icons/icons/CheckIcon.js';
import ChevronDownIcon from '../icons/icons/ChevronDownIcon.js';
import { type IconName, iconRegistry } from '../icons/registry.js';

export type ChatModeMenuProps = {
  modes: readonly ChatMode[];
  value: string;
  onChange: (value: string) => void;
  /** The chat's Auto-approve switch, shown under the modes. Left out, the menu has none. */
  autoApprove?: { checked: boolean; onCheckedChange: (checked: boolean) => void };
};

/**
 * The mode the person has picked for the chat `key`: their pick, else the chat's stored mode when
 * the app still lists it, else the first listed mode. `undefined` when the app lists no modes. The
 * setter's `forKey` carries a pick over to another key, such as a new chat's saved id.
 */
export function useChatMode({
  modes,
  key,
  stored,
}: {
  modes: readonly ChatMode[] | undefined;
  key: string;
  stored: string | undefined;
}): [string | undefined, (value: string, forKey?: string) => void] {
  const [choice, setChoice] = useState<{ key: string; value: string }>();
  const listed = (value: string | undefined) =>
    modes?.some((mode) => mode.value === value) ? value : undefined;

  const mode = modes?.length
    ? (listed(choice?.key === key ? choice.value : undefined) ?? listed(stored) ?? modes[0]?.value)
    : undefined;

  return [mode, (value, forKey = key) => setChoice({ key: forKey, value })];
}

function ModeIcon({ icon }: { icon?: string }) {
  const Icon = icon && Object.hasOwn(iconRegistry, icon) ? iconRegistry[icon as IconName] : null;

  return Icon ? <Icon className="fb-composer-select__icon" aria-hidden="true" /> : null;
}

/** The composer's one control for the chat's mode, with the Auto-approve switch inside. */
export function ChatModeMenu({ modes, value, onChange, autoApprove }: ChatModeMenuProps) {
  const selected = modes.find((mode) => mode.value === value);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          slide="none"
          aria-label={`Mode: ${selected?.label ?? value}${autoApprove?.checked ? ', Auto-approve on' : ''}`}
          className="fb-composer-select__trigger fb-mode-menu__trigger"
        >
          <ModeIcon icon={selected?.icon} />
          <span className="fb-composer-select__trigger-label">{selected?.label ?? value}</span>
          {autoApprove?.checked ? (
            <span className="fb-mode-menu__auto" aria-hidden="true">
              Auto
            </span>
          ) : null}
          <ChevronDownIcon className="fb-composer-select__chevron" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="fb-composer-select__content">
        {modes.map((mode) => (
          <DropdownMenuItem
            key={mode.value}
            onSelect={() => onChange(mode.value)}
            className="fb-composer-select__item"
          >
            <span className="fb-composer-select__item-option">
              <ModeIcon icon={mode.icon} />
              <span className="fb-composer-select__item-label">{mode.label}</span>
            </span>
            {mode.value === value ? (
              <CheckIcon className="fb-composer-select__check" strokeWidth={4} />
            ) : null}
          </DropdownMenuItem>
        ))}
        {autoApprove ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              checked={autoApprove.checked}
              onCheckedChange={autoApprove.onCheckedChange}
              onSelect={(event) => event.preventDefault()}
              className="fb-dropdown-menu__item fb-composer-select__item fb-mode-menu__switch"
            >
              <span className="fb-composer-select__item-label">Auto-approve</span>
              <span
                className="fb-switch fb-switch--default fb-switch--sm fb-switch--default"
                data-state={autoApprove.checked ? 'checked' : 'unchecked'}
                aria-hidden="true"
              >
                <span
                  className="fb-switch__thumb"
                  data-state={autoApprove.checked ? 'checked' : 'unchecked'}
                />
              </span>
            </DropdownMenuCheckboxItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
