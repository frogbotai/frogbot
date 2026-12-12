'use client';

import { Children, type ReactNode, useRef } from 'react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/dropdown-menu.js';
import AttachmentIcon from '../../icons/icons/AttachmentIcon.js';
import PlusSignIcon from '../../icons/icons/PlusSignIcon.js';
import TerminalIcon from '../../icons/icons/TerminalIcon.js';
import { useComposer, usePromptFocus } from './controls.js';

export type ComposerAddMenuProps = {
  /** Items after "Add files or photos" and "Slash commands", such as `ComposerMenuItem`s. */
  children?: ReactNode;
};

/**
 * The default `AddMenu`: the composer's + button. It opens the file picker, or a menu once there is
 * more than files to offer. "Add files or photos" shows when the app has file uploads, and "Slash
 * commands" when the composer is empty and there are commands.
 */
export function ComposerAddMenu({ children }: ComposerAddMenuProps) {
  const { addFiles: onFiles, disabled, openCommands: onCommands } = useComposer();
  const items = Children.toArray(children);
  const input = useRef<HTMLInputElement>(null);
  const promptFocus = usePromptFocus();

  if (!onFiles && !onCommands && items.length === 0) return null;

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

  if (!onCommands && items.length === 0) {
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
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) promptFocus.requested = false;
        }}
      >
        <DropdownMenuTrigger asChild>{trigger('Add files and more')}</DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          side="top"
          className="fb-composer-add__content"
          onCloseAutoFocus={(event) => {
            if (!promptFocus.requested) return;

            promptFocus.requested = false;
            event.preventDefault();
            promptFocus.focus();
          }}
        >
          {onFiles && (
            <DropdownMenuItem onSelect={() => input.current?.click()}>
              <AttachmentIcon />
              Add files or photos
            </DropdownMenuItem>
          )}
          {onCommands && (
            <DropdownMenuItem onSelect={onCommands}>
              <TerminalIcon />
              Slash commands
            </DropdownMenuItem>
          )}
          {(onFiles || onCommands) && items.length > 0 && <DropdownMenuSeparator />}
          {items}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
