'use client';

import { type ReactNode, useRef } from 'react';

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemIndicator,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/dropdown-menu.js';
import AttachmentIcon from '../../icons/icons/AttachmentIcon.js';
import CheckIcon from '../../icons/icons/CheckIcon.js';
import PlusSignIcon from '../../icons/icons/PlusSignIcon.js';
import TerminalIcon from '../../icons/icons/TerminalIcon.js';

/** An item in the composer's + menu. Give `checked` for an on/off setting. */
export type ComposerAction = {
  id: string;
  label: string;
  icon?: ReactNode;
  checked?: boolean;
  disabled?: boolean;
  onSelect: () => void;
};

export type ComposerAddMenuProps = {
  actions?: readonly ComposerAction[];
  disabled?: boolean;
  /** Adds picked files. Without it the menu has no "Add files or photos" item. */
  onFiles?: (files: File[]) => void;
  /** Opens the slash command menu. Without it the menu has no "Slash commands" item. */
  onCommands?: () => void;
};

/** The composer's + button: the file picker, or a menu once there is more than files to offer. */
export function ComposerAddMenu({
  actions = [],
  disabled,
  onFiles,
  onCommands,
}: ComposerAddMenuProps) {
  const input = useRef<HTMLInputElement>(null);
  const keepFocus = useRef(false);

  if (!onFiles && !onCommands && actions.length === 0) return null;

  const fileInput = onFiles && (
    <input
      ref={input}
      type="file"
      multiple
      tabIndex={-1}
      className="fb-attachments__input"
      onChange={(event) => {
        onFiles(Array.from(event.target.files ?? []));
        event.target.value = '';
      }}
    />
  );

  const trigger = (label: string, onClick?: () => void) => (
    <button
      type="button"
      disabled={disabled}
      aria-label={label}
      onClick={onClick}
      className="fb-attachments__add fb-slide-up-1"
    >
      <PlusSignIcon className="fb-attachments__add-icon" />
    </button>
  );

  if (!onCommands && actions.length === 0) {
    return (
      <>
        {fileInput}
        {trigger('Add files', () => input.current?.click())}
      </>
    );
  }

  return (
    <>
      {fileInput}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{trigger('Add files and more')}</DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          side="top"
          className="fb-composer-add__content"
          onCloseAutoFocus={(event) => {
            if (!keepFocus.current) return;

            keepFocus.current = false;
            event.preventDefault();
          }}
        >
          {onFiles && (
            <DropdownMenuItem onSelect={() => input.current?.click()}>
              <AttachmentIcon />
              Add files or photos
            </DropdownMenuItem>
          )}
          {onCommands && (
            <DropdownMenuItem
              onSelect={() => {
                keepFocus.current = true;
                onCommands();
              }}
            >
              <TerminalIcon />
              Slash commands
            </DropdownMenuItem>
          )}
          {(onFiles || onCommands) && actions.length > 0 && <DropdownMenuSeparator />}
          {actions.map((action) =>
            action.checked === undefined ? (
              <DropdownMenuItem
                key={action.id}
                disabled={action.disabled}
                onSelect={action.onSelect}
              >
                {action.icon}
                {action.label}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuCheckboxItem
                key={action.id}
                checked={action.checked}
                disabled={action.disabled}
                onCheckedChange={action.onSelect}
                className="fb-dropdown-menu__item fb-slide-right-1"
              >
                {action.icon}
                {action.label}
                <DropdownMenuItemIndicator className="fb-composer-add__check">
                  <CheckIcon />
                </DropdownMenuItemIndicator>
              </DropdownMenuCheckboxItem>
            ),
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
