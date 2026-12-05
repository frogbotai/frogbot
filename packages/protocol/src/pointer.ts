/** Which store a file pointer names: `asset` is a chat asset, `file` is the files collection. */
export type FilePointerRole = 'asset' | 'file';

/** A file pointer as text, `<role>:<id>`, such as `asset:12` or `file:7`. The server validates the id. */
export type FilePointerText = `${FilePointerRole}:${string}`;
