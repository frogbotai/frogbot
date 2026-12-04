'use client';

import { createContext, type ReactNode, use, useMemo, useSyncExternalStore } from 'react';

import type { SidePanelEntry } from '../../components/side-panel-host.js';
import type { ToolRenderer, ToolRendererProps } from '../tool-registry.js';

/** A tool call the panel can show: its renderer and the props its card got. */
export type ToolView = {
  label: string;
  render: ToolRenderer['render'];
  props: Omit<ToolRendererProps, 'placement' | 'openPanel'>;
};

type Listener = () => void;

function createToolViewStore() {
  const views = new Map<string, ToolView>();
  const listeners = new Set<Listener>();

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

      if (
        current &&
        current.render === view.render &&
        current.label === view.label &&
        current.props.part === view.props.part &&
        current.props.isReadonly === view.props.isReadonly &&
        Boolean(current.props.addToolOutput) === Boolean(view.props.addToolOutput)
      ) {
        return;
      }

      views.set(id, view);
      listeners.forEach((listener) => listener());
    },
  };
}

type ToolViewStore = ReturnType<typeof createToolViewStore>;

const ToolViewsContext = createContext<ToolViewStore | undefined>(undefined);

/**
 * Holds the tool calls that can open in the side panel. `ChatProvider` mounts it; a provider
 * inside another shares the outer store, so the panel the outer chat draws still finds them.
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
