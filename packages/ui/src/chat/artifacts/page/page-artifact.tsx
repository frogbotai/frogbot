'use client';

import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '../../../components/button.js';
import { CodeBlock } from '../../code-block.js';
import { ViewerLoading } from '../../panel/viewers/notice.js';
import { useChatProvider } from '../../provider.js';
import type { ArtifactActionContext, ArtifactViewProps } from '../types.js';
import {
  PAGE_BLANK_MESSAGE,
  PAGE_ERROR_CHARACTERS,
  PAGE_ERROR_LIMIT,
  PAGE_ERROR_MESSAGE,
  PAGE_PREVIEW_MESSAGE,
  PAGE_THEME_MESSAGE,
  pagePreview,
  pageSrcdoc,
  previewNonce,
  readPageTokens,
} from './page-document.js';

const STREAM_REFRESH_MS = 400;

/** A live page that hasn't fired `load` by then is reported as stuck. */
export const PAGE_LOAD_TIMEOUT_MS = 10_000;

/** Ask agent to fix sends at most this many errors, each cut to this many characters. */
const FIX_ERRORS = 3;
const FIX_CHARACTERS = 200;

type PageTheme = { dark: boolean; tokens: Record<string, string> };

/** What's wrong with the live page, from the host: it showed nothing, or it never loaded. */
type PageProblem = 'blank' | 'stuck';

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

function clip(text: string, length: number): string {
  const flat = text.replace(/\s+/g, ' ').trim().replace(/`/g, "'");

  return flat.length > length ? `${flat.slice(0, length - 1)}…` : flat;
}

/**
 * The message Ask agent to fix sends as the person: one line saying what's wrong, then at most
 * three of the page's errors, each cut short and fenced as text the page wrote, so a long or
 * crafted error can neither flood the chat nor pass as the person's words.
 */
export function fixRequest(
  title: string | null,
  problem: { errors: readonly string[] } | PageProblem,
): string {
  const name = title ? `"${title}"` : 'the page';

  if (problem === 'blank') return `The page ${name} loads but shows nothing. Please fix it.`;

  if (problem === 'stuck') return `The page ${name} doesn't finish loading. Please fix it.`;

  const { errors } = problem;
  const shown = errors.slice(0, FIX_ERRORS).map((error) => `- ${clip(error, FIX_CHARACTERS)}`);
  const more = errors.length > FIX_ERRORS ? [`- …and ${errors.length - FIX_ERRORS} more`] : [];
  const count = errors.length === 1 ? 'an error' : `${errors.length} errors`;

  return [
    `The page ${name} shows ${count}. Please fix ${errors.length === 1 ? 'it' : 'them'}.`,
    'The text comes from the page:',
    '```text',
    ...shown,
    ...more,
    '```',
  ].join('\n');
}

function fileName(title: string | null): string {
  const base = (title ?? 'page').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'page';

  return `${base}.html`;
}

function htmlFile({ content, title }: ArtifactActionContext<string>): File {
  return new File([typeof content === 'string' ? content : ''], fileName(title), {
    type: 'text/html',
  });
}

function download(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');

  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function usePageDocument(
  html: string,
  streaming: boolean,
  theme: PageTheme | undefined,
  nonce: string,
) {
  const loaded = useRef<{ html: string; streaming: boolean; theme: PageTheme }>(undefined);
  const ready = theme !== undefined;
  const reuse =
    loaded.current &&
    loaded.current.streaming === streaming &&
    (streaming || loaded.current.html === html);

  if (theme && !reuse) loaded.current = { html, streaming, theme };

  const baked = loaded.current?.theme;
  const seed = streaming ? (loaded.current?.html ?? html) : html;

  return useMemo(
    () =>
      ready && baked
        ? pageSrcdoc({
            dark: baked.dark,
            html: seed,
            nonce,
            preview: streaming,
            tokens: baked.tokens,
          })
        : undefined,
    [baked, nonce, ready, seed, streaming],
  );
}

function Notice({ actions, children }: { actions: ReactNode; children: ReactNode }) {
  return (
    <div className="fb-page__errors" role="alert">
      <p>{children}</p>
      <div className="fb-page__actions">{actions}</div>
    </div>
  );
}

/**
 * The built-in `page` kind: the agent's HTML in an opaque-origin sandbox whose CSP blocks `fetch`
 * and external resources, with the theme's tokens. While the agent streams it, an inert preview
 * swaps in each version in place, keeping its scroll, with no agent scripts; once it's done,
 * scripts run. Uncaught errors, a page that shows nothing and a page that never loads each show
 * a bar that can ask the agent to fix it. The ••• menu shows the source, reloads the page,
 * downloads it as `.html` and saves it to the app's files.
 */
export function PageArtifact({
  artifact,
  askAgent,
  content,
  setActions,
  streaming,
}: ArtifactViewProps<string>) {
  const provider = useChatProvider();
  const root = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const theme = useTheme(root);
  const html = useThrottled(typeof content === 'string' ? content : '', streaming);
  const [nonce] = useState(previewNonce);
  const [errors, setErrors] = useState<readonly string[]>([]);
  const [problem, setProblem] = useState<PageProblem>();
  const [source, setSource] = useState(false);
  const [run, setRun] = useState(0);
  const [loadedRun, setLoadedRun] = useState<number>();
  const srcdoc = usePageDocument(html, streaming, theme, nonce);
  const saveFile = provider?.manifest?.files ? provider.adapter.saveFile : undefined;
  const empty = !streaming && html.trim() === '';
  const live = srcdoc !== undefined && !streaming && !empty && !source;

  const sendTheme = () => {
    if (theme && !streaming) {
      frame.current?.contentWindow?.postMessage({ type: PAGE_THEME_MESSAGE, ...theme }, '*');
    }
  };

  const sendPreview = () => {
    if (streaming) {
      frame.current?.contentWindow?.postMessage(
        { type: PAGE_PREVIEW_MESSAGE, ...pagePreview(html) },
        '*',
      );
    }
  };

  useEffect(() => {
    setActions([
      {
        label: 'Copy HTML',
        icon: 'copy',
        primary: true,
        onSelect: ({ content: page }) => {
          if (typeof page === 'string') void navigator.clipboard?.writeText(page);
        },
      },
      { label: source ? 'Preview' : 'View source', onSelect: () => setSource((shown) => !shown) },
      { label: 'Reload', disabled: streaming, onSelect: () => setRun((count) => count + 1) },
      { label: 'Download .html', onSelect: (context) => download(htmlFile(context)) },
      ...(saveFile
        ? [
            {
              label: 'Save to Files',
              onSelect: (context: ArtifactActionContext<string>) =>
                void saveFile(htmlFile(context)),
            },
          ]
        : []),
    ]);
  }, [saveFile, setActions, source, streaming]);

  useEffect(() => {
    setErrors([]);
    setProblem(undefined);
  }, [srcdoc, streaming, run]);

  useEffect(sendTheme, [streaming, theme]);

  useEffect(sendPreview, [html, streaming]);

  useEffect(() => {
    if (!live || loadedRun === run) return;

    const timer = setTimeout(
      () => setProblem((current) => current ?? 'stuck'),
      PAGE_LOAD_TIMEOUT_MS,
    );

    return () => clearTimeout(timer);
  }, [live, loadedRun, run, srcdoc]);

  useEffect(() => {
    const onMessage = (event: MessageEvent<unknown>) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;

      const data = event.data as { type?: unknown; message?: unknown } | null;

      if (data?.type === PAGE_BLANK_MESSAGE) {
        setProblem('blank');

        return;
      }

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

  const ask = (sent: Parameters<typeof fixRequest>[1]) =>
    askAgent
      ? () => {
          askAgent(fixRequest(artifact.title, sent));
          setErrors([]);
          setProblem(undefined);
        }
      : undefined;

  const reload = (
    <Button onClick={() => setRun((count) => count + 1)} size="sm" type="button" variant="ghost">
      Reload
    </Button>
  );

  const askButton = (onClick: (() => void) | undefined) =>
    onClick ? (
      <Button onClick={onClick} size="sm" type="button" variant="outline">
        Ask agent to fix
      </Button>
    ) : null;

  const bar =
    streaming || source ? null : errors.length > 0 ? (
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
        <div className="fb-page__actions">{askButton(ask({ errors }))}</div>
      </div>
    ) : problem ? (
      <Notice
        actions={
          <>
            {reload}
            {askButton(ask(problem))}
          </>
        }
      >
        {problem === 'blank'
          ? "This page didn't show anything."
          : "This page didn't finish loading."}
      </Notice>
    ) : null;

  return (
    <div className="fb-page" ref={root}>
      {bar}
      {source ? (
        <div className="fb-page__source">
          <CodeBlock code={html} language="html" />
        </div>
      ) : empty ? (
        <p className="fb-page__empty" role="note">
          This page is empty.
        </p>
      ) : srcdoc !== undefined ? (
        <iframe
          className="fb-page__frame"
          data-run={run}
          key={streaming ? 'preview' : `live-${run}`}
          onLoad={() => {
            if (streaming) sendPreview();
            else {
              setLoadedRun(run);
              sendTheme();
            }
          }}
          ref={frame}
          referrerPolicy="no-referrer"
          sandbox="allow-scripts"
          srcDoc={srcdoc}
          title={artifact.title ?? 'Page'}
        />
      ) : (
        <ViewerLoading label="Loading page…" />
      )}
    </div>
  );
}
