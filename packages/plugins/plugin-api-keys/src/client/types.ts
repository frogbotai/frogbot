/** A row of the API keys list, as its cells receive it. */
export type ApiKeyRow = {
  id: string | number;
  name?: string;
  owner?: unknown;
  revokedAt?: string | null;
};
