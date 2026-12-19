import type { FrogBotRequest } from 'frogbot';

export type ProbeEntry = { name: string; frogbot: boolean };

export const probeLog: ProbeEntry[] = [];

export function clearProbeLog() {
  probeLog.length = 0;
}

export function record(name: string, req: FrogBotRequest | undefined) {
  probeLog.push({ name, frogbot: typeof req?.frogbot?.find === 'function' });
}

export function seen(name: string): boolean[] {
  return probeLog.filter((entry) => entry.name === name).map((entry) => entry.frogbot);
}
