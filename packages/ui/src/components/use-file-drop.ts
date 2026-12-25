'use client';

import { type DragEvent, useRef, useState } from 'react';

function carriesFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

/**
 * Takes files dragged in from outside the page: spread `dropProps` on the area, and `over` is true
 * while files are over it. Drags from inside the page, such as moving rows, pass through untouched.
 */
export function useFileDrop({
  disabled,
  onFiles,
}: {
  disabled?: boolean;
  onFiles: (files: File[]) => void;
}) {
  const depth = useRef(0);
  const [over, setOver] = useState(false);

  const leave = () => {
    depth.current = 0;
    setOver(false);
  };

  return {
    over: over && !disabled,
    dropProps: {
      onDragEnter: (event: DragEvent) => {
        if (disabled || !carriesFiles(event)) return;

        event.preventDefault();
        depth.current += 1;
        setOver(true);
      },
      onDragLeave: (event: DragEvent) => {
        if (!carriesFiles(event)) return;

        depth.current -= 1;

        if (depth.current <= 0) leave();
      },
      onDragOver: (event: DragEvent) => {
        if (disabled || !carriesFiles(event)) return;

        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      },
      onDrop: (event: DragEvent) => {
        if (!carriesFiles(event)) return;

        leave();

        if (disabled) return;

        event.preventDefault();

        const files = Array.from(event.dataTransfer.files);

        if (files.length > 0) onFiles(files);
      },
    },
  };
}
