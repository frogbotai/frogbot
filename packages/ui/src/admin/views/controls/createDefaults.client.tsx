'use client';

import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useRef,
} from 'react';

type Defaults = () => Record<string, unknown>;

const CreateDefaultsContext = createContext<RefObject<Defaults | undefined> | null>(null);

/** Lets the view inside the frame tell the frame's create buttons what a new record starts with. */
export function CreateDefaultsProvider({ children }: { children: ReactNode }) {
  const ref = useRef<Defaults | undefined>(undefined);

  return <CreateDefaultsContext.Provider value={ref}>{children}</CreateDefaultsContext.Provider>;
}

/**
 * Sets what the frame's create buttons fill in while the caller is mounted, such as the
 * calendar's selected day. Pass `undefined` for a blank record.
 */
export function useCreateDefaults(defaults: Defaults | undefined): void {
  const ref = useContext(CreateDefaultsContext);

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
  const ref = useContext(CreateDefaultsContext);

  return useCallback(() => ref?.current?.() ?? {}, [ref]);
}
