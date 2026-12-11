import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, type Page, test } from '@playwright/test';

import { prepareView, shootView } from './__helpers/viewShots';
import { timezoneId, todayDate } from './fixtures/crm/shared';

const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'test-results', 'crm-views');

const views = [
  { name: 'companies-list', path: '/collections/companies' },
  { name: 'companies-gallery', path: '/collections/companies/gallery' },
  { name: 'companies-board', path: '/collections/companies/board' },
  { name: 'contacts-list', path: '/collections/contacts' },
  { name: 'deals-list', path: '/collections/deals' },
  { name: 'deals-board', path: '/collections/deals/board' },
  { name: 'activities-list', path: '/collections/activities' },
  { name: 'activities-calendar', path: `/collections/activities/calendar?date=${todayDate}` },
  { name: 'tasks-list', path: '/collections/tasks' },
  { name: 'tasks-board', path: '/collections/tasks/board' },
  { name: 'tasks-calendar', path: `/collections/tasks/calendar?date=${todayDate}` },
  { name: 'media-gallery', path: '/collections/media/gallery' },
];

test.use({ timezoneId });

function watchErrors(page: Page) {
  const errors: string[] = [];

  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });

  page.on('pageerror', (error) => errors.push(`page: ${error.message}`));

  page.on('requestfailed', (request) => {
    if (request.failure()?.errorText !== 'net::ERR_ABORTED') {
      errors.push(`request: ${request.method()} ${request.url()} ${request.failure()?.errorText}`);
    }
  });

  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`response: ${response.status()} ${response.url()}`);
  });

  return errors;
}

for (const view of views) {
  test(`shoots the ${view.name} view with no errors`, async ({ page }) => {
    test.setTimeout(60_000);

    const errors = watchErrors(page);

    await prepareView(page);
    await page.goto(view.path);

    const files = await shootView(page, view.name, { path: shots });

    expect(files).toHaveLength(4);

    for (const file of files) expect(existsSync(file)).toBe(true);

    expect(errors).toEqual([]);
  });
}

test('shoots the tasks board and list with the record panel open, with no errors', async ({
  page,
}) => {
  test.setTimeout(120_000);

  const errors = watchErrors(page);

  await prepareView(page);
  const found = await page.request.get(
    `/api/tasks?where[title][equals]=${encodeURIComponent('Prepare the wholesale portal demo')}&limit=1`,
  );

  const [task] = ((await found.json()) as { docs: Array<{ id: number }> }).docs;

  for (const view of [
    { name: 'tasks-board-panel', path: `/collections/tasks/board?record=${task.id}` },
    { name: 'tasks-list-panel', path: `/collections/tasks?record=${task.id}` },
  ]) {
    await page.goto(view.path);

    const files = await shootView(page, view.name, {
      path: shots,
      waitFor: '.fb-record-panel-title__input',
    });

    expect(files).toHaveLength(4);
  }

  expect(errors).toEqual([]);
});

async function resetBoardPreferences(page: Page, slug: string) {
  for (const key of [
    `frogbot:collection-view:${slug}`,
    `collection-${slug}`,
    `collection-${slug}-view-board`,
  ]) {
    await page.request.delete(`/api/payload-preferences/${key}`);
  }
}

test('folds card facts into "+N" once relationship names arrive, instead of cutting them', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await resetBoardPreferences(page, 'deals');
  await page.goto('/collections/deals/board');
  await page.locator('.fb-card__meta').first().waitFor();

  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const rows = [...document.querySelectorAll<HTMLElement>('.fb-card__meta')];
          const folded = (row: HTMLElement) => row.querySelector('.fb-card__meta-more') !== null;

          return {
            cut: rows.filter((row) => row.scrollWidth > row.clientWidth + 1 && !folded(row)).length,
            folded: rows.some(folded),
            loading: rows.some((row) => /Loading/.test(row.textContent ?? '')),
          };
        }),
      { timeout: 10_000 },
    )
    .toEqual({ cut: 0, folded: true, loading: false });

  await resetBoardPreferences(page, 'deals');
});

test('keeps the phone column chip strip 32 px tall with its chips whole on tall boards', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });

  for (const slug of ['deals', 'tasks']) {
    await resetBoardPreferences(page, slug);
    await page.goto(`/collections/${slug}/board`);
    await page.locator('.frog-board-chips__chip').first().waitFor();
    await page.locator('.fb-card__title').first().waitFor();

    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const strip = document.querySelector('.frog-board-chips')!.getBoundingClientRect();
            const chip = document.querySelector('.frog-board-chips__chip')!.getBoundingClientRect();

            return {
              chipCut: chip.bottom > strip.bottom + 0.5 || chip.top < strip.top - 0.5,
              strip: Math.round(strip.height),
            };
          }),
        { message: slug },
      )
      .toEqual({ chipCut: false, strip: 32 });

    await resetBoardPreferences(page, slug);
  }
});

test('keeps the phone Undo button 32 px tall with a 44 px tap area inside its toast', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await resetBoardPreferences(page, 'tasks');

  const found = await page.request.get(
    `/api/tasks?where[title][equals]=${encodeURIComponent('Follow up #5')}&limit=1&depth=0`,
  );

  const [task] = ((await found.json()) as { docs: Array<{ id: number }> }).docs;

  await page.request.patch(`/api/tasks/${task.id}`, { data: { completed: false } });

  await page.goto(`/collections/tasks/board?record=${task.id}`);
  await page.locator('.fb-record-panel-header__complete', { hasText: 'Mark complete' }).click();

  const toast = page.locator('.payload-toast-item.fb-undo-toast', { hasText: 'completed' });
  const undo = toast.getByRole('button', { name: 'Undo' });

  await expect(undo).toBeVisible();

  const { box, button } = await toast.evaluate(async (element) => {
    await Promise.all(element.getAnimations({ subtree: true }).map(({ finished }) => finished));

    const rect = (node: Element) => {
      const { height, width, x, y } = node.getBoundingClientRect();

      return { height, width, x, y };
    };

    return { box: rect(element), button: rect(element.querySelector('.fb-undo-toast__action')!) };
  });

  const hits = await page.evaluate(
    ({ x, above, below }) =>
      [above, below].map(
        (y) => document.elementFromPoint(x, y)?.closest('.fb-undo-toast__action') !== null,
      ),
    {
      above: button.y - 5,
      below: button.y + button.height + 5,
      x: button.x + button.width / 2,
    },
  );

  expect(Math.round(button.height)).toBe(32);
  expect(Math.round(box.height)).toBeLessThanOrEqual(48);
  expect(button.y - 6).toBeGreaterThanOrEqual(box.y - 0.5);
  expect(button.y + button.height + 6).toBeLessThanOrEqual(box.y + box.height + 0.5);
  expect(hits).toEqual([true, true]);

  await page.mouse.click(button.x + button.width / 2, button.y - 5);

  await expect
    .poll(async () => {
      const response = await page.request.get(`/api/tasks/${task.id}?depth=0`);

      return ((await response.json()) as { completed?: boolean }).completed;
    })
    .toBe(false);

  await page.request.patch(`/api/tasks/${task.id}`, { data: { completed: false } });
  await resetBoardPreferences(page, 'tasks');
});
