import { formatBytes } from '../lib/format-bytes.js';
import { matchesMimeType } from './rules.js';
import type { FormQuestion, FormValue } from './types.js';

export function isFiles(value: FormValue | undefined): value is File[] {
  return Array.isArray(value) && value.some((item) => typeof item !== 'string');
}

/** What's wrong with the chosen files, checked as the server will, or nothing. */
export function fileProblem(question: FormQuestion, files: File[]): string | undefined {
  const maxFiles = question.maxFiles ?? 1;

  if (files.length > maxFiles) {
    return maxFiles === 1 ? 'Attach one file.' : `Attach up to ${maxFiles} files.`;
  }

  for (const file of files) {
    if (question.maxFileSize !== undefined && file.size > question.maxFileSize) {
      return `"${file.name}" is larger than ${formatBytes(question.maxFileSize)}.`;
    }

    const { mimeTypes = [] } = question;

    if (!matchesMimeType(file.type, mimeTypes)) {
      return `"${file.name}" isn't an accepted type (${mimeTypes.join(', ')}).`;
    }
  }
}

/** The limits shown under a file input, like "Up to 3 files, 10 MB each." */
export function fileHint(question: FormQuestion): string {
  const maxFiles = question.maxFiles ?? 1;
  const count = maxFiles === 1 ? 'One file' : `Up to ${maxFiles} files`;
  const size = question.maxFileSize === undefined ? '' : `, ${formatBytes(question.maxFileSize)}`;

  return `${count}${size}${maxFiles > 1 && size ? ' each' : ''}.`;
}
