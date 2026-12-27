# `@frogbotai/piece-graphql`

Send GraphQL queries and mutations to HTTP endpoints, with optional failsafe handling.

## Usage

```ts
import { createGraphql } from '@frogbotai/piece-graphql';

export const graphql = createGraphql();
```

`sendRequest` refuses private, loopback and link-local addresses, including the cloud metadata address `169.254.169.254`, as `@frogbotai/piece-http` does. Pass `createGraphql({ allowPrivateNetwork: true })` to call your own internal services.

## Actions

| Upstream action slug | Previous wrapper export | Native action | Notes                                                                                       |
| -------------------- | ----------------------- | ------------- | ------------------------------------------------------------------------------------------- |
| `send_request`       | `sendRequest`           | `sendRequest` | GET and HEAD encode the operation in the URL. `use_proxy` and `proxy_settings` are omitted. |

The upstream piece registers no triggers.
