import { credentialFilesReq, credentialReq } from '../pieces/fetchRecorder.js';

export { body, calls, json, stubFetch as stubGraph } from '../pieces/fetchRecorder.js';

export const delegated = {
  accessToken: 'user-token',
  cloud: 'login.microsoftonline.com',
  tenantId: 'common',
};

export const appOnly = {
  tenantId: 'contoso.onmicrosoft.com',
  clientId: 'app-id',
  clientSecret: 'app-secret',
  mailbox: 'sales@acme.com',
};

export const req = (credential: unknown = delegated, extra?: Record<string, unknown>) =>
  credentialReq(credential, extra);

export const filesReq = (credential: unknown = delegated) => credentialFilesReq(credential);
