'use client';

import { useEffect, useRef, useState } from 'react';

import { Button } from '../../../components/button.js';
import type { ArtifactViewProps } from '../types.js';
import {
  PAGE_ERROR_LIMIT,
  PAGE_ERROR_MESSAGE,
  pageSrcdoc,
  readPageTokens,
} from './page-document.js';

const STREAM_REFRESH_MS = 400;

function isDark(element: Element | null): boolean {
  return element?.closest('[data-theme]')?.getAttribute('data-theme') === 'dark';
}

function useTheme(ref: React.RefObject<HTMLElement | null>) {
  const [theme, setTheme] = useState<{ dark: boolean; tokens: Record<string, string> }>();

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

    observer.observe(document.documentElement, {
      attributeFilter: ['data-theme', 'class'],
      attributes: true,
      subtree: true,
    });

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
  const list = errors.map((error) => `- ${error}`).join('\n');

  return `${name} shows ${errors.length === 1 ? 'this error' : 'these errors'}:\n${list}\nPlease fix it.`;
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
  const srcdoc = theme
    ? pageSrcdoc({ dark: theme.dark, html, preview: streaming, tokens: theme.tokens })
    : undefined;

  useEffect(() => setErrors([]), [srcdoc, streaming]);

  useEffect(() => {
    const onMessage = (event: MessageEvent<unknown>) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;

      const data = event.data as { type?: unknown; message?: unknown } | null;

      if (data?.type !== PAGE_ERROR_MESSAGE || typeof data.message !== 'string') return;

      const message = data.message;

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
          <p>
            {errors.length === 1
              ? 'This page hit an error: '
              : `This page hit ${errors.length} errors. First: `}
            <code>{errors[0]}</code>
          </p>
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
