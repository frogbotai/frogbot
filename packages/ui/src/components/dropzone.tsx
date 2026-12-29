'use client';

import type { HTMLAttributes, ReactNode } from 'react';

import UploadIcon from '../icons/icons/UploadIcon.js';
import { useFileDrop } from './use-file-drop.js';

export type DropzoneProps = HTMLAttributes<HTMLDivElement> & {
  /** Gets the files dropped from outside the page. */
  onFiles: (files: File[]) => void;
  /** What the overlay says while files are over it. Default `Drop files to upload`. */
  label?: ReactNode;
  disabled?: boolean;
};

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
  const { dropProps, over } = useFileDrop({ disabled, onFiles });

  return (
    <div
      {...props}
      {...dropProps}
      className={`fb-dropzone${over ? ' fb-dropzone--over' : ''}${className ? ` ${className}` : ''}`}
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
