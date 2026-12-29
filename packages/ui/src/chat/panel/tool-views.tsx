'use client';

import {
  createContext,
  type ReactNode,
  use,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react';

import type { SidePanelEntry } from '../../components/side-panel-host.js';
import type { ToolRenderer, ToolRendererProps } from '../tool-registry.js';

/** A tool call the panel can show: its renderer and the props its card got. */
export type ToolView = {
  label: string;
  render: ToolRenderer['render'];
  props: Omit<ToolRendererProps, 'placement' | 'openPanel'>;
};

type Listener = () => void;

function sameView(current: ToolView, view: ToolView): boolean {
  return (
    current.render === view.render &&
    current.label === view.label &&
    current.props.part === view.props.part &&
    current.props.isReadonly === view.props.isReadonly &&
    current.props.channelLabel === view.props.channelLabel &&
    Boolean(current.props.addToolOutput) === Boolean(view.props.addToolOutput) &&
    Boolean(current.props.dismiss) === Boolean(view.props.dismiss)
  );
}

function createToolViewStore() {
  const views = new Map<string, ToolView>();
  const latest = new Map<string, ToolView['props']>();
  const autoOpened = new Set<string>();
  const streamed = new Set<string>();
  const holders = new Map<string, number>();
  const failedRecords = new Set<string>();
  const listeners = new Set<Listener>();
  let queue: Promise<unknown> = Promise.resolve();

  return {
    subscribe(listener: Listener) {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    get: (id: string) => views.get(id),
    set(id: string, view: ToolView) {
      const current = views.get(id);

      latest.set(id, view.props);

      if (current && sameView(current, view)) return;

      const { addToolOutput, dismiss } = view.props;

      views.set(id, {
        ...view,
        props: {
          ...view.props,
          addToolOutput: addToolOutput
            ? (output) => latest.get(id)?.addToolOutput?.(output) ?? Promise.resolve()
            : undefined,
          dismiss: dismiss ? () => latest.get(id)?.dismiss?.() ?? Promise.resolve() : undefined,
        },
      });

      listeners.forEach((listener) => listener());
    },
    hold(id: string): () => void {
      holders.set(id, (holders.get(id) ?? 0) + 1);

      return () => {
        const left = (holders.get(id) ?? 1) - 1;

        if (left > 0) {
          holders.set(id, left);

          return;
        }

        holders.delete(id);
        latest.delete(id);

        if (views.delete(id)) listeners.forEach((listener) => listener());
      };
    },
    markStreamed(id: string) {
      streamed.add(id);
    },
    streamed: (id: string) => streamed.has(id),
    claimAutoOpen(id: string): boolean {
      if (autoOpened.has(id)) return false;

      autoOpened.add(id);

      return true;
    },
    releaseAutoOpen(id: string) {
      autoOpened.delete(id);
    },
    failRecord(entryId: string) {
      if (failedRecords.has(entryId)) return;

      failedRecords.add(entryId);
      listeners.forEach((listener) => listener());
    },
    forgetFailedRecord(entryId: string) {
      failedRecords.delete(entryId);
    },
    recordFailed: (entryId: string) => failedRecords.has(entryId),
    inOrder<T>(task: () => Promise<T>): Promise<T> {
      const next = queue.then(task);

      queue = next.catch(() => undefined);

      return next;
    },
  };
}

type ToolViewStore = ReturnType<typeof createToolViewStore>;

const ToolViewsContext = createContext<ToolViewStore | undefined>(undefined);

/**
 * What this chat session remembers about its tool calls: the views the side panel can show (each
 * kept while its card or the panel shows it, so a long session doesn't keep every call's output),
 * which calls arrived live, which opened by themselves, and which records failed to load.
 * `ChatProvider` mounts it; a provider inside another shares the outer store, so the panel the
 * outer chat draws still finds them.
 */
export function ToolViewsProvider({ children }: { children: ReactNode }) {
  const parent = use(ToolViewsContext);
  const store = useMemo(() => parent ?? createToolViewStore(), [parent]);

  return <ToolViewsContext value={store}>{children}</ToolViewsContext>;
}

/** The store of tool calls the panel can show, inside `ChatProvider`. */
export function useToolViews(): ToolViewStore | undefined {
  return use(ToolViewsContext);
}

/** Keeps the view of call `id` in the store while the calling component is mounted. */
export function useHoldToolView(id: string | undefined): void {
  const store = use(ToolViewsContext);

  useEffect(() => (store && id !== undefined ? store.hold(id) : undefined), [id, store]);
}

/** One tool call's view, re-rendering when its part changes. */
export function useToolView(id: string | undefined): ToolView | undefined {
  const store = use(ToolViewsContext);

  return useSyncExternalStore(
    (listener) => store?.subscribe(listener) ?? (() => undefined),
    () => (store && id !== undefined ? store.get(id) : undefined),
    () => undefined,
  );
}

/** The panel entry for a tool call. */
export function toolEntry({ id, label }: { id: string; label: string }): SidePanelEntry {
  return { id, kind: 'tool', label };
}
