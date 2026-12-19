'use client';

import { useEditDepth, useHotkey as usePayloadHotkey } from '@payloadcms/ui';
import { createContext, type ReactNode, use } from 'react';

const HeaderCopyDepth = createContext<number | undefined>(undefined);

/**
 * Marks the record panel header's copy of a component the hidden edit form also renders, such as
 * the collection's `edit.PublishButton`, at the edit depth it sits at.
 */
export function HeaderCopy({ children }: { children: ReactNode }) {
  const depth = useEditDepth();

  return <HeaderCopyDepth value={depth}>{children}</HeaderCopyDepth>;
}

/**
 * Payload's `useHotkey`, quiet in the record panel header's copy of a component, so a shortcut
 * such as Cmd/Ctrl+S fires once, from the hidden edit form's copy. A drawer opened from the
 * header's copy sits one edit depth deeper and keeps its shortcuts.
 */
export function useHotkey(...[options, func]: Parameters<typeof usePayloadHotkey>): void {
  const held = use(HeaderCopyDepth);

  usePayloadHotkey(
    { ...options, editDepth: held === options.editDepth ? 0 : options.editDepth },
    func,
  );
}
