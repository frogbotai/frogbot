import type { Repository } from '../types.js';

export type WorkspaceSelection = {
  environmentKey: string;
  /** An empty list explicitly starts this thread with no repositories. */
  repositories: Repository[];
};

/** An environment version safe to return to its owner. Secrets are represented by name and hosts only. */
export type SavedEnvironment = {
  key: string;
  series: string;
  revision: number;
  name: string;
  image: string;
  cpus: number;
  memoryMb: number;
  diskGb: number;
  source: 'blank' | 'repo';
  repo: string;
  branch: string;
  setup: string;
  start: string;
  env: Record<string, string>;
  setupNetwork: 'open' | 'limited' | 'none' | 'custom';
  setupHosts?: string[];
  network: 'limited' | 'open' | 'custom' | 'none';
  hosts: string[];
  secrets: { name: string; hosts: string[] }[];
  archived: boolean;
};

/** Omit a secret value only to keep a previous binding with the same name and hosts. */
export type SavedEnvironmentInput = Omit<
  SavedEnvironment,
  'key' | 'series' | 'revision' | 'archived' | 'secrets'
> &
  Partial<Pick<SavedEnvironment, 'key' | 'series' | 'revision' | 'archived'>> & {
    secrets: { name: string; hosts: string[]; value?: string }[];
  };
