/** The live counter, in whole seconds rounded down: `0s`, `59s`, `1m 0s`, `1m 19s`, `1h 0m 5s`. */
export function formatElapsed(ms: number) {
  const total = Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 1000)) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;

  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;

  return `${seconds}s`;
}

/** A finished span, rounded to the nearest second: `8s`, `1m`, `1m 19s`, `1h`, `1h 5m`; undefined under half a second. */
export function formatDuration(ms: number) {
  if (!Number.isFinite(ms)) return undefined;

  const total = Math.round(ms / 1000);

  if (total <= 0) return undefined;
  if (total < 60) return `${total}s`;

  const minutes = Math.floor(total / 60);
  const seconds = total % 60;

  if (minutes < 60) return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`;

  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}
