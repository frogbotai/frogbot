'use client';

import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '@frogbotai/ui';
import { useState } from 'react';

/** Asks for one name, such as a new folder's. `onDone` gets it, or nothing when cancelled. */
export function NameDialog({
  initial,
  label,
  onDone,
  open,
  title,
}: {
  initial: string;
  label: string;
  onDone: (name: string | undefined) => void;
  open: boolean;
  title: string;
}) {
  const [value, setValue] = useState(initial);

  return (
    <Dialog
      onOpenChange={(next) => {
        if (!next) onDone(undefined);

        setValue(initial);
      }}
      open={open}
    >
      <DialogContent>
        <form
          className="fb-drive-name"
          onSubmit={(event) => {
            event.preventDefault();
            onDone(value.trim() || undefined);
            setValue(initial);
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <Input
            aria-label={label}
            autoFocus
            onChange={(event) => setValue(event.target.value)}
            onFocus={(event) => event.target.select()}
            value={value}
          />
          <DialogFooter>
            <Button onClick={() => onDone(undefined)} type="button" variant="outline">
              Cancel
            </Button>
            <Button disabled={!value.trim()} type="submit">
              Create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
