'use client';

import { createContext, type ReactNode, use, useMemo, useSyncExternalStore } from 'react';

import type { ChatPlatformAdapter } from '../adapter.js';
import { type ArtifactState, type ArtifactStore, createArtifactStore } from './store.js';
import type { ArtifactKinds } from './types.js';

type ArtifactsContextValue = {
  adapter: ChatPlatformAdapter;
  store: ArtifactStore;
  kinds: ArtifactKinds;
};

const ArtifactsContext = createContext<ArtifactsContextValue | undefined>(undefined);

/**
 * Holds the chat's artifacts and the components that show each kind. `ChatProvider` mounts it.
 * Inside another with the same adapter it shares that one's store, so both see the same artifacts.
 */
export function ArtifactsProvider({
  adapter,
  children,
  kinds,
}: {
  adapter: ChatPlatformAdapter;
  children: ReactNode;
  kinds: ArtifactKinds;
}) {
  const parent = use(ArtifactsContext);
  const outer = parent?.adapter === adapter ? parent.store : undefined;
  const store = useMemo(() => outer ?? createArtifactStore(adapter), [adapter, outer]);
  const value = useMemo(() => ({ adapter, store, kinds }), [adapter, kinds, store]);

  return <ArtifactsContext value={value}>{children}</ArtifactsContext>;
}

/** The chat's artifact store and kind components, inside `ChatProvider`. */
export function useArtifacts(): ArtifactsContextValue | undefined {
  return use(ArtifactsContext);
}

/** How many times the chat's turn stopped or failed while this provider was mounted. */
export function useArtifactStops(): number {
  const store = use(ArtifactsContext)?.store;

  return useSyncExternalStore(
    (listener) => store?.subscribe(listener) ?? (() => undefined),
    () => store?.stops() ?? 0,
    () => 0,
  );
}

const NONE: ArtifactState = { streaming: false, dirty: false, saving: false, failed: false };

/** One artifact's state, re-rendering only when it changes. */
export function useArtifact(key: string | undefined): ArtifactState {
  const store = use(ArtifactsContext)?.store;

  return useSyncExternalStore(
    (listener) => store?.subscribe(listener) ?? (() => undefined),
    () => (store && key !== undefined ? store.get(key) : NONE),
    () => NONE,
  );
}
