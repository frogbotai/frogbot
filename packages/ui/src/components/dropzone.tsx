'use client';

import { type DragEvent, type HTMLAttributes, type ReactNode, useRef, useState } from 'react';

import UploadIcon from '../icons/icons/UploadIcon.js';

export type DropzoneProps = HTMLAttributes<HTMLDivElement> & {
  /** Gets the files dropped from outside the page. */
  onFiles: (files: File[]) => void;
  /** What the overlay says while files are over it. Default `Drop files to upload`. */
  label?: ReactNode;
  disabled?: boolean;
};

function carriesFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

/**
 * An area that takes files dragged in from outside the page, with an overlay while they're over
 * it. Drags from inside the page, such as moving rows, pass through untouched.
 */
export function Dropzone({
  children,
  className,
  disabled,
  label = 'Drop files to upload',
  onFiles,
  ...props
}: DropzoneProps) {
  const depth = useRef(0);
  const [over, setOver] = useState(false);

  const leave = () => {
    depth.current = 0;
    setOver(false);
  };

  return (
    <div
      {...props}
      className={`fb-dropzone${over ? ' fb-dropzone--over' : ''}${className ? ` ${className}` : ''}`}
      onDragEnter={(event) => {
        if (disabled || !carriesFiles(event)) return;

        event.preventDefault();
        depth.current += 1;
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (disabled || !carriesFiles(event)) return;

        depth.current -= 1;

        if (depth.current <= 0) leave();
      }}
      onDragOver={(event) => {
        if (disabled || !carriesFiles(event)) return;

        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={(event) => {
        if (disabled || !carriesFiles(event)) return;

        event.preventDefault();
        leave();

        const files = Array.from(event.dataTransfer.files);

        if (files.length > 0) onFiles(files);
      }}
    >
      {children}
      {over ? (
        <div aria-hidden className="fb-dropzone__overlay">
          <UploadIcon />
          <span>{label}</span>
        </div>
      ) : null}
    </div>
  );
}
