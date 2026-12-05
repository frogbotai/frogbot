const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

/** The most of an OLE file read to look for its encryption stream. */
const OLE_READ_LIMIT = 64 * 1024 * 1024;

/** What the panel says about a password-protected Office file. */
export const ENCRYPTED_MESSAGE = 'This file is password-protected. Download it to open it.';

/** What the panel says about a `.doc`, `.xls` or `.ppt` file. */
export const LEGACY_OFFICE_MESSAGE =
  'This is an older Office format. Save it as .docx, .xlsx, or .pptx to preview it, or download it to open locally.';

/** Whether `bytes` start like an OLE compound file: a legacy Office file or encrypted OOXML. */
export function isOleHead(bytes: Uint8Array): boolean {
  return OLE_SIGNATURE.every((byte, index) => bytes[index] === byte);
}

async function oleProblem(blob: Blob | undefined): Promise<string> {
  if (!blob || blob.size > OLE_READ_LIMIT) return LEGACY_OFFICE_MESSAGE;

  const [{ oleStreamNames }, buffer] = await Promise.all([
    import('./ole-streams.js'),
    blob.arrayBuffer(),
  ]);

  return oleStreamNames(new Uint8Array(buffer)).includes('EncryptionInfo')
    ? ENCRYPTED_MESSAGE
    : LEGACY_OFFICE_MESSAGE;
}

/**
 * A `problem` check for Office files: they are zip archives, so they start with `PK\x03\x04`. An
 * OLE file under an Office name is either password-protected, when it has an `EncryptionInfo`
 * stream, or an older `.doc`, `.xls` or `.ppt` file, and the notice says which.
 */
export function zipProblem(label: string) {
  return (bytes: Uint8Array, file?: { blob: Blob }): string | undefined | Promise<string> => {
    if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
      return undefined;
    }

    if (isOleHead(bytes)) return oleProblem(file?.blob);

    return `This file isn't a readable ${label} file.`;
  };
}

/** A `problem` check for older Office files: only says when one is password-protected. */
export function legacyProblem(
  bytes: Uint8Array,
  file?: { blob: Blob },
): undefined | Promise<string | undefined> {
  if (!isOleHead(bytes)) return undefined;

  return oleProblem(file?.blob).then((message) =>
    message === ENCRYPTED_MESSAGE ? message : undefined,
  );
}
