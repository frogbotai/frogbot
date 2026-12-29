import type { AutonumberScope } from '../../config/sanitized.js';
import { joinPath } from './joinPath.js';
import type { Field } from './types.js';

type AutonumberKind =
  | { type: 'autonumber'; scope?: string }
  | { type: 'autonumberKey'; number?: string; prefix?: string };

export type OnAutonumber = (path: string, scope?: AutonumberScope) => void;

export type OnAutonumberKey = (
  path: string,
  key: { number: { name: string; path: string }; prefix: string },
) => void;

export function getAutonumberKind(field: Field): AutonumberKind | undefined {
  const admin = 'admin' in field ? (field.admin as { custom?: unknown } | undefined) : undefined;
  const custom = admin?.custom as { frogbot?: { kind?: { type?: unknown } } } | undefined;
  const kind = custom?.frogbot?.kind;

  return kind?.type === 'autonumber' || kind?.type === 'autonumberKey'
    ? (kind as AutonumberKind)
    : undefined;
}

/** Refuses a numbered field inside an array or blocks, and reports any other one to the collection. */
export function checkAutonumber({
  kind,
  onAutonumber,
  onAutonumberKey,
  owner,
  parent,
  path,
  repeated,
}: {
  kind: AutonumberKind;
  onAutonumber?: OnAutonumber;
  onAutonumberKey?: OnAutonumberKey;
  owner: string;
  parent: string;
  path: string;
  repeated: boolean;
}): void {
  if (repeated) {
    const label = kind.type === 'autonumber' ? 'Autonumber' : 'Autonumber key';

    throw new Error(
      `[frogbot] ${label} field '${path}' in ${owner} can't be inside an array or blocks.`,
    );
  }

  if (kind.type === 'autonumber') {
    const { scope } = kind;

    onAutonumber?.(path, scope ? { name: scope, path: joinPath(parent, scope) } : undefined);

    return;
  }

  const { number, prefix } = kind;

  if (number && prefix) {
    onAutonumberKey?.(path, { number: { name: number, path: joinPath(parent, number) }, prefix });
  }
}
