/**
 * Runs `work(item, index)` over the items, at most `limit` at a time, and returns the results in
 * order. When one fails, it starts no more.
 */
export async function mapLimit(items, limit, work) {
  const results = [];
  let next = 0;

  const worker = async () => {
    while (next < items.length) {
      const index = next++;

      try {
        results[index] = await work(items[index], index);
      } catch (error) {
        next = items.length;
        throw error;
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));

  return results;
}
