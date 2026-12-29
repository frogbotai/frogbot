import type { Where } from 'payload';
import { buildFilenameWhere } from 'payload/internal';

import type { SanitizedUploadConfig } from './types.js';

export type FilenameWhereProps = {
  filename: string;
  upload?: Pick<SanitizedUploadConfig, 'variants'>;
};

/** A `where` for the records that store `filename`: as their file, its original or one of `upload`'s variants. */
export function filenameWhere({ filename, upload }: FilenameWhereProps): Where {
  return buildFilenameWhere({ filename, variants: upload?.variants });
}
