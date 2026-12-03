import { type FrogBotRequest, problemResponse } from 'frogbot';

const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );

const style = `:root { color-scheme: light dark; --bg: #ffffff; --fg: #090e1b; --muted: #6a7084; --link: #166d30; }
@media (prefers-color-scheme: dark) { :root { --bg: #090e1b; --fg: #e6e9ef; --muted: #8a8f99; --link: #3acf6a; } }
html { background: var(--bg); color: var(--fg); }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; font: 400 14px/24px Inter, system-ui, sans-serif; }
main { box-sizing: border-box; width: min(24rem, 100vw); padding: 32px 16px; }
h1 { margin: 0 0 8px; font-size: 24px; line-height: 32px; font-weight: 600; }
p { margin: 0 0 16px; }
.hint, code { color: var(--muted); }
a { color: var(--link); }`;

/**
 * A refusal as a plain page for a browser, or a Problem for any other client. Both show only the
 * error's title, hint and code, never which check failed.
 */
export async function failure({
  req,
  error,
  headers,
  retry,
}: {
  req: FrogBotRequest;
  error: unknown;
  headers: Headers;
  retry?: string;
}): Promise<Response> {
  const problem = problemResponse(error, { req, logger: req.frogbot.logger });

  problem.headers.forEach((value, key) => {
    if (key !== 'content-type') headers.set(key, value);
  });

  if (!(req.headers.get('accept') ?? '').includes('text/html')) {
    headers.set('content-type', problem.headers.get('content-type')!);

    return new Response(problem.body, { status: problem.status, headers });
  }

  const { title, hint, code } = (await problem.json()) as {
    title: string;
    hint?: string;
    code: string;
  };

  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'");

  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>Sign-in failed</title><style>${style}</style></head><body><main><h1>${escape(title)}</h1>${hint ? `<p class="hint">${escape(hint)}</p>` : ''}${retry ? `<p><a href="${escape(retry)}">Try again</a></p>` : ''}<p><code>${escape(code)}</code></p></main></body></html>`,
    { status: problem.status, headers },
  );
}
