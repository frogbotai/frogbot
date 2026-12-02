/** The `unsupported` warnings among those an SDK call returned, which mean an option was dropped. */
export function unsupportedWarnings(warnings: readonly unknown[] | undefined): unknown[] {
  return (warnings ?? []).filter(
    (warning) =>
      typeof warning === 'object' &&
      warning !== null &&
      (warning as { type?: unknown }).type === 'unsupported',
  );
}
