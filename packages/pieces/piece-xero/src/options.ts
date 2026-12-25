import type { XeroClient } from './client.js';

export async function tenantOptions({
  client,
  signal,
}: {
  client: XeroClient;
  signal?: AbortSignal;
}) {
  const tenants = await client.listTenants(signal);

  return tenants.map(({ tenantId, tenantName }) => ({ label: tenantName, value: tenantId }));
}
