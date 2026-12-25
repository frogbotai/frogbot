/**
 * Reads ahead until `ready` accepts the text so far or the source ends, so a route can still pick
 * its status. The returned stream starts with that text.
 */
export async function peekStream(
  source: ReadableStream<string>,
  ready: (text: string) => boolean = () => true,
): Promise<{ first: string; stream: ReadableStream<string> }> {
  const reader = source.getReader();
  let first = '';
  let ended = false;

  while (!ended && !(first && ready(first))) {
    const { done, value } = await reader.read();

    ended = done;
    first += value ?? '';
  }

  const stream = new ReadableStream<string>({
    start(controller) {
      if (first) controller.enqueue(first);
      if (ended) controller.close();
    },
    async pull(controller) {
      const { done, value } = await reader.read();

      if (done) {
        controller.close();
      } else {
        controller.enqueue(value);
      }
    },
    cancel: (reason) => reader.cancel(reason),
  });

  return { first, stream };
}
