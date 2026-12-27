import config from '@frogbot-config';
import { getFrogBot } from 'frogbot';

import { readPreviewToken } from '../../../../workspace/previewToken';

type Args = { params: Promise<{ token: string; path?: string[] }> };

const text = (status: number, message: string) =>
  new Response(message, { status });

/** Passes a request on to a port in a VM, so the browser never needs to reach the VM itself. */
async function handler(request: Request, { params }: Args): Promise<Response> {
  const { path = [], token } = await params;
  const frogbot = await getFrogBot({ config });
  const preview = readPreviewToken(frogbot.config.secret, token);

  if (!preview) {
    return text(403, 'This preview link expired. Open the preview again.');
  }

  const { headers, url } = await frogbot.vm.endpoint({
    id: preview.vmId,
    port: preview.port,
    protocol: 'http',
  });

  const target = new URL(path.map(encodeURIComponent).join('/'), `${url}/`);

  target.search = new URL(request.url).search;

  const type = request.headers.get('content-type');
  const answer = await fetch(target, {
    method: request.method,
    headers: { ...headers, ...(type ? { 'content-type': type } : {}) },
    redirect: 'manual',
    ...(['GET', 'HEAD'].includes(request.method)
      ? {}
      : { body: await request.arrayBuffer() }),
  }).catch(() => undefined);

  if (!answer) {
    return text(
      502,
      `Nothing answers on port ${preview.port} in the VM. Ask the agent to start the app again.`,
    );
  }

  return new Response(answer.body, {
    status: answer.status,
    headers: {
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
      'content-security-policy': 'sandbox allow-scripts allow-forms',
      'content-type':
        answer.headers.get('content-type') ?? 'application/octet-stream',
    },
  });
}

/** The sandboxed page has no origin of its own, so its JSON posts ask first. */
export const OPTIONS = () =>
  new Response(null, {
    headers: {
      'access-control-allow-headers': '*',
      'access-control-allow-methods': '*',
      'access-control-allow-origin': '*',
    },
  });

export {
  handler as DELETE,
  handler as GET,
  handler as PATCH,
  handler as POST,
  handler as PUT,
};
