# `@frogbotai/piece-http`

Send HTTP requests, read web pages and parse absolute URLs without a configured credential.

## Usage

```ts
import { createHttp } from '@frogbotai/piece-http';

export const http = createHttp();
```

`sendRequest` and `fetchPage` refuse private, loopback and link-local addresses, including the cloud metadata address `169.254.169.254`. They connect only to addresses they have checked, on every redirect. Pass `createHttp({ allowPrivateNetwork: true })` to call your own internal services.

The check makes its own connections, so while it is on, requests skip the app's global dispatcher (`setGlobalDispatcher`) and any HTTP proxy, including one set with `NODE_USE_ENV_PROXY`. With `allowPrivateNetwork: true`, requests go through them as plain `fetch` does.

## Actions

| Upstream action slug | Previous wrapper export | Native action | Notes                                                                                                                |
| -------------------- | ----------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------- |
| `send_request`       | `sendRequest`           | `sendRequest` | Uses `fetch`; workflow retry controls are omitted. Proxies apply only with `allowPrivateNetwork: true`.              |
| —                    | —                       | `fetchPage`   | Reads a page as markdown (default), text or HTML. Refuses pages over 5 MB, timeouts over 120 s and non-text content. |
| `parse_url`          | `parseUrl`              | `parseUrl`    | Output keys use native camelCase.                                                                                    |
