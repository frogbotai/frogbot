import { expect, type Page } from '@playwright/test';

const created = new WeakMap<Page, string[]>();

/** Adds a record through the API. {@link removeRecords} deletes it after the test. */
export async function createRecord<Doc extends { id: number | string }>(
  page: Page,
  collection: string,
  data: Record<string, unknown>,
): Promise<Doc> {
  const response = await page.request.post(`/api/${collection}`, { data });

  expect(response.ok()).toBe(true);

  const { doc } = (await response.json()) as { doc: Doc };

  created.set(page, [...(created.get(page) ?? []), `/api/${collection}/${doc.id}`]);

  return doc;
}

/** Deletes what {@link createRecord} added, so later specs on the same database don't meet it. */
export async function removeRecords(page: Page): Promise<void> {
  for (const path of created.get(page)?.reverse() ?? []) {
    expect((await page.request.delete(path)).ok()).toBe(true);
  }

  created.delete(page);
}
