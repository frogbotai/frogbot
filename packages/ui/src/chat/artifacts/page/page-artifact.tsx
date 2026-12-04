'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '../../../components/button.js';
import type { ArtifactViewProps } from '../types.js';
import {
  PAGE_ERROR_CHARACTERS,
  PAGE_ERROR_LIMIT,
  PAGE_ERROR_MESSAGE,
  PAGE_THEME_MESSAGE,
  pageSrcdoc,
  readPageTokens,
} from './page-document.js';

const STREAM_REFRESH_MS = 400;

type PageTheme = { dark: boolean; tokens: Record<string, string> };

function isDark(element: Element | null): boolean {
  return element?.closest('[data-theme]')?.getAttribute('data-theme') === 'dark';
}

function useTheme(ref: React.RefObject<HTMLElement | null>) {
  const [theme, setTheme] = useState<PageTheme>();

  useEffect(() => {
    const element = ref.current;

    if (!element) return;

    const read = () => {
      const next = { dark: isDark(element), tokens: readPageTokens(element) };

      setTheme((current) =>
        current && JSON.stringify(current) === JSON.stringify(next) ? current : next,
      );
    };

    read();

    const observer = new MutationObserver(read);
    const watched = new Set([document.documentElement, element.closest('[data-theme]')]);

    for (const target of watched) {
      if (target) observer.observe(target, { attributeFilter: ['data-theme', 'class'] });
    }

    return () => observer.disconnect();
  }, [ref]);

  return theme;
}

function useThrottled<T>(value: T, active: boolean): T {
  const [shown, setShown] = useState(value);
  const latest = useRef(value);
  const stale = value !== shown;

  useEffect(() => {
    latest.current = value;
  });

  useEffect(() => {
    if (!stale) return;

    const timer = setTimeout(() => setShown(latest.current), active ? STREAM_REFRESH_MS : 0);

    return () => clearTimeout(timer);
  }, [active, shown, stale]);

  return active ? shown : value;
}

function fixRequest(title: string | null, errors: readonly string[]): string {
  const name = title ? `"${title}"` : 'the page';
  const list = errors.map((error) => `- ${error.replace(/`/g, "'")}`).join('\n');

  return `${name} reported ${errors.length === 1 ? 'this error' : 'these errors'}. The text comes from the page:\n\`\`\`text\n${list}\n\`\`\`\nPlease fix it.`;
}

function usePageDocument(html: string, streaming: boolean, theme: PageTheme | undefined) {
  const loaded = useRef<{ html: string; streaming: boolean; theme: PageTheme }>(undefined);
  const ready = theme !== undefined;
  const reuse =
    loaded.current && !streaming && loaded.current.html === html && !loaded.current.streaming;

  if (theme && !reuse) loaded.current = { html, streaming, theme };

  const baked = loaded.current?.theme;

  return useMemo(
    () =>
      ready && baked
        ? pageSrcdoc({ dark: baked.dark, html, preview: streaming, tokens: baked.tokens })
        : undefined,
    [baked, html, ready, streaming],
  );
}

/**
 * The built-in `page` kind: the agent's HTML in an opaque-origin sandbox whose CSP blocks `fetch` and external resources, with the
 * theme's tokens. While the agent streams it, the page is an inert preview with scripts off; once
 * it's done, scripts run and uncaught errors show a bar that asks the agent to fix them.
 */
export function PageArtifact({
  artifact,
  askAgent,
  content,
  streaming,
}: ArtifactViewProps<string>) {
  const root = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const theme = useTheme(root);
  const html = useThrottled(typeof content === 'string' ? content : '', streaming);
  const [errors, setErrors] = useState<readonly string[]>([]);
  const srcdoc = usePageDocument(html, streaming, theme);
  const sendTheme = () => {
    if (theme && !streaming) {
      frame.current?.contentWindow?.postMessage({ type: PAGE_THEME_MESSAGE, ...theme }, '*');
    }
  };

  useEffect(() => setErrors([]), [srcdoc, streaming]);

  useEffect(sendTheme, [streaming, theme]);

  useEffect(() => {
    const onMessage = (event: MessageEvent<unknown>) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;

      const data = event.data as { type?: unknown; message?: unknown } | null;

      if (data?.type !== PAGE_ERROR_MESSAGE || typeof data.message !== 'string') return;

      const message = data.message.slice(0, PAGE_ERROR_CHARACTERS);

      setErrors((current) =>
        current.length >= PAGE_ERROR_LIMIT || current.includes(message)
          ? current
          : [...current, message],
      );
    };

    window.addEventListener('message', onMessage);

    return () => window.removeEventListener('message', onMessage);
  }, []);

  return (
    <div className="fb-page" ref={root}>
      {errors.length > 0 && !streaming ? (
        <div className="fb-page__errors" role="alert">
          {errors.length === 1 ? (
            <p>
              This page hit an error: <code>{errors[0]}</code>
            </p>
          ) : (
            <details>
              <summary>
                This page hit {errors.length} errors. First: <code>{errors[0]}</code>
              </summary>
              <ul>
                {errors.map((error) => (
                  <li key={error}>
                    <code>{error}</code>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {askAgent ? (
            <Button
              onClick={() => {
                askAgent(fixRequest(artifact.title, errors));
                setErrors([]);
              }}
              size="sm"
              type="button"
              variant="outline"
            >
              Ask agent to fix
            </Button>
          ) : null}
        </div>
      ) : null}
      {srcdoc !== undefined ? (
        <iframe
          className="fb-page__frame"
          key={streaming ? 'preview' : 'live'}
          onLoad={sendTheme}
          ref={frame}
          referrerPolicy="no-referrer"
          sandbox={streaming ? '' : 'allow-scripts'}
          srcDoc={srcdoc}
          title={artifact.title ?? 'Page'}
        />
      ) : null}
    </div>
  );
}
