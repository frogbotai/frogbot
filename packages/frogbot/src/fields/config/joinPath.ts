export function joinPath(parent: string, name: string): string {
  return [parent, name].filter(Boolean).join('.');
}
