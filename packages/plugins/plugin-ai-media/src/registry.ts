/** Where each tool saves its files, so `aiMediaPlugin` can check it when the config loads. */
export const destinations = new WeakMap<object, { collection: string }>();
