import { expect, type Page, test } from '@playwright/test';

import { installClock } from './__helpers/clock';

test.use({ timezoneId: 'America/New_York' });

const title = 'Evening handoff in New York';
const dueDate = '2027-03-10T02:30:00.000Z';
const storedDay = 'Mar 10, 2027';

let taskId: number | undefined;
const extraTasks: number[] = [];

function watchHydration(page: Page) {
  const errors: string[] = [];
  const hydration = /hydrat|#418|#423|#425/i;

  page.on('console', (message) => {
    if (message.type() === 'error' && hydration.test(message.text())) errors.push(message.text());
  });

  page.on('pageerror', (error) => {
    if (hydration.test(error.message)) errors.push(error.message);
  });

  return errors;
}

async function zoneCookie(page: Page) {
  const cookies = await page.context().cookies();

  return cookies.find(({ name }) => name === 'frogbot-tz')?.value;
}

test.beforeEach(async ({ page }) => {
  const projects = await page.request.get('/api/projects?limit=1&depth=0');
  const project = ((await projects.json()) as { docs: { id: number }[] }).docs[0];
  const created = await page.request.post('/api/tasks', {
    data: { dueDate, project: project.id, title },
  });

  taskId = ((await created.json()) as { doc: { id: number } }).doc.id;
});

test.afterEach(async ({ page }) => {
  for (const id of [taskId, ...extraTasks.splice(0)]) {
    if (id !== undefined) await page.request.delete(`/api/tasks/${id}`);
  }

  taskId = undefined;
  await page.request.delete('/api/payload-preferences/collection-tasks-view-list');
});

const listPath = `/collections/tasks?where[title][equals]=${encodeURIComponent(title)}`;

for (const width of [1280, 390]) {
  test(`a day-only date near midnight shows its own day in New York with no hydration error at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.context().clearCookies({ name: 'frogbot-tz' });

    const errors = watchHydration(page);

    await page.goto(listPath);

    await expect(page.locator('td.cell-dueDate').first()).toHaveText(storedDay);

    await expect.poll(() => zoneCookie(page)).toBe('America/New_York');
    expect(errors).toEqual([]);

    await expect(page.locator('td.cell-dueDate time').first()).toHaveAttribute('datetime', dueDate);
  });
}

test('a fixed test clock keeps dates in the zone the server rendered while they hydrate', async ({
  page,
}) => {
  await installClock(page, '2027-03-08T15:00:00.000Z');
  await page.context().clearCookies({ name: 'frogbot-tz' });

  const errors = watchHydration(page);

  await page.goto(listPath);

  await expect(page.locator('td.cell-dueDate').first()).toHaveText(storedDay);
  await expect.poll(() => zoneCookie(page)).toBe('America/New_York');
  expect(errors).toEqual([]);
});

test('a past date on a done task stays plain in the list, which leaves out the done field', async ({
  page,
}) => {
  const projects = await page.request.get('/api/projects?limit=1&depth=0');
  const project = ((await projects.json()) as { docs: { id: number }[] }).docs[0];
  const doneTitle = 'Finished evening handoff';
  const created = await page.request.post('/api/tasks', {
    data: {
      completed: true,
      dueDate: '2020-03-10T02:30:00.000Z',
      project: project.id,
      title: doneTitle,
    },
  });

  extraTasks.push(((await created.json()) as { doc: { id: number } }).doc.id);

  await page.goto(`/collections/tasks?where[title][equals]=${encodeURIComponent(doneTitle)}`);

  const time = page.locator('td.cell-dueDate time').first();

  await expect(time).toHaveText('Mar 10, 2020');
  await expect(time).not.toHaveClass(/fb-record-date--overdue/);
});

test('the board card and the panel show the same day as the list, with no hydration error', async ({
  page,
}) => {
  const errors = watchHydration(page);

  await page.goto('/collections/tasks/board');

  const card = page.locator('.frog-board__card', { hasText: title });

  await expect(card).toContainText(storedDay);

  await expect.poll(() => zoneCookie(page)).toBe('America/New_York');

  await page.goto(`/collections/tasks?record=${taskId}`);

  await expect(
    page.locator('.fb-record-panel').getByRole('button', { exact: true, name: 'Due Date' }),
  ).toHaveText(storedDay);
  expect(errors).toEqual([]);
});

test('the dashboard renders the same day on the server once the zone cookie is set', async ({
  page,
}) => {
  const me = (await (await page.request.get('/api/users/me')).json()) as { user: { id: number } };
  const projects = await page.request.get('/api/projects?limit=1&depth=0');
  const project = ((await projects.json()) as { docs: { id: number }[] }).docs[0];
  const created = await page.request.post('/api/tasks', {
    data: {
      assignee: me.user.id,
      dueDate: '2020-03-10T02:30:00.000Z',
      project: project.id,
      title: 'Overdue evening handoff',
    },
  });

  extraTasks.push(((await created.json()) as { doc: { id: number } }).doc.id);

  const errors = watchHydration(page);

  await page.context().clearCookies({ name: 'frogbot-tz' });
  await page.goto('/');

  const row = page.locator('.fb-query-widget li', { hasText: 'Overdue evening handoff' });

  await expect(row.locator('time')).toHaveText('Mar 10, 2020');
  await expect(row.locator('time')).toHaveClass(/fb-query-widget__date--overdue/);
  await expect.poll(() => zoneCookie(page)).toBe('America/New_York');
  expect(errors).toEqual([]);

  const html = await (await page.request.get(page.url())).text();

  expect(html).toContain('Mar 10, 2020');
  expect(html).not.toContain('Mar 9, 2020');
});

test('the list writes updatedAt as time ago, like every other FrogBot view', async ({ page }) => {
  await page.goto(`${listPath}&columns=${encodeURIComponent('["title","updatedAt"]')}`);

  const cell = page.locator('td.cell-updatedAt').first();

  await expect(cell).toHaveText(/ago|now/);
  await expect(cell.locator('time')).toHaveCount(1);
});
