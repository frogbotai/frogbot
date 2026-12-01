'use client';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CopyValue,
} from '@frogbotai/ui';
import { useConfig } from '@frogbotai/ui/admin';
import { useEffect, useState } from 'react';

type ConnectCardProps = {
  canAddPeople: boolean;
  model: string;
};

/** The gateway's address, its default model, a curl example, and links to keys, people and usage. */
export function ConnectCard({ canAddPeople, model }: ConnectCardProps) {
  const { config } = useConfig();
  const [origin, setOrigin] = useState(config.serverURL);

  useEffect(() => {
    if (!config.serverURL) setOrigin(window.location.origin);
  }, [config.serverURL]);

  const url = `${origin}${config.routes.api}/v1`;
  const curl = [
    `curl ${url}/chat/completions \\`,
    `  -H "Authorization: Bearer $FROGBOT_API_KEY" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '{`,
    `    "model": "${model}",`,
    `    "messages": [{ "role": "user", "content": "Hello" }]`,
    `  }'`,
  ].join('\n');

  return (
    <Card className="gateway-connect">
      <CardHeader>
        <CardTitle>Connect a client</CardTitle>
        <CardDescription>
          Any OpenAI- or Anthropic-compatible client works, such as the OpenAI
          SDK, the Anthropic SDK, opencode or curl. Point it at this address and
          sign it in with one of your API keys.
        </CardDescription>
      </CardHeader>
      <CardContent className="gateway-connect__content">
        <dl className="gateway-connect__values">
          <dt>Base URL</dt>
          <dd>
            <CopyValue value={url} />
          </dd>
          <dt>Default model</dt>
          <dd>
            <CopyValue value={model} />
          </dd>
        </dl>
        <pre className="gateway-connect__example">
          <code>{curl}</code>
        </pre>
        <div className="gateway-connect__actions">
          <a href="/collections/api-keys">Create an API key</a>
          {canAddPeople ? (
            <a href="/collections/users/create">Add a person</a>
          ) : null}
          <a href="/collections/usage-logs">See usage</a>
        </div>
      </CardContent>
    </Card>
  );
}
