import { vi } from 'vitest';

type Listener = (event: MessageEvent<string>) => void;

/** The browser's `EventSource`, driven by the test with `emit`. As in a browser, a closed one stays silent. */
export class FakeEventSource {
  static all: FakeEventSource[] = [];
  closed = false;
  listeners = new Map<string, Listener[]>();

  constructor(
    public url: string,
    public init?: EventSourceInit,
  ) {
    FakeEventSource.all.push(this);
  }

  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close() {
    this.closed = true;
  }

  emit(type: string, data = '') {
    if (this.closed) return;

    this.listeners.get(type)?.forEach((listener) => listener({ data } as MessageEvent<string>));
  }
}

export const openSources = () => FakeEventSource.all.filter(({ closed }) => !closed);

export function stubEventSource() {
  FakeEventSource.all = [];
  vi.stubGlobal('EventSource', FakeEventSource);
}
