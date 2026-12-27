'use client';

import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from 'react';

type Defaults = () => Record<string, unknown>;

const CreateDefaultsContext = createContext<{
  ref: RefObject<Defaults | undefined>;
  initial?: Record<string, unknown>;
} | null>(null);

/** Lets the view inside the frame tell the frame's create buttons what a new record starts with. */
export function CreateDefaultsProvider({
  children,
  initial,
}: {
  children: ReactNode;
  initial?: Record<string, unknown>;
}) {
  const ref = useRef<Defaults | undefined>(undefined);

  const value = useMemo(() => ({ initial, ref }), [initial]);

  return <CreateDefaultsContext.Provider value={value}>{children}</CreateDefaultsContext.Provider>;
}

/**
 * Sets what the frame's create buttons fill in while the caller is mounted, such as the
 * calendar's selected day. Pass `undefined` for a blank record.
 */
export function useCreateDefaults(defaults: Defaults | undefined): void {
  const ref = useContext(CreateDefaultsContext)?.ref;

  useEffect(() => {
    if (!ref) return;
    ref.current = defaults;

    return () => {
      if (ref.current === defaults) ref.current = undefined;
    };
  }, [defaults, ref]);
}

/** Reads the defaults the view set when a create button is pressed, or an empty record. */
export function useReadCreateDefaults(): () => Record<string, unknown> {
  const context = useContext(CreateDefaultsContext);

  return useCallback(() => ({ ...context?.initial, ...context?.ref.current?.() }), [context]);
}
