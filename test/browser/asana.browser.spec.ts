import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, type Page, test } from '@playwright/test';

import { readAdminColor, setAdminTheme } from './__helpers/adminTheme';
import { timelineStart } from './__helpers/timelineDate';
import { forgetViewSetup } from './__helpers/viewSetup';
import { prepareView, shootView, themes } from './__helpers/viewShots';
import { timezoneId, todayDate } from './fixtures/crm/shared';

const shots = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'test-results',
  'asana-views',
);

const projectRow = (page: Page, name: string) =>
  page.locator('.asana-projects .fb-list__item', { hasText: name });

const views = [
  { name: 'tasks-list', path: '/collections/tasks' },
  { name: 'tasks-board', path: '/collections/tasks/board' },
  {
    name: 'tasks-timeline',
    path: `/collections/tasks/timeline?date=${timelineStart(todayDate, 'week')}&mode=week`,
    bars: true,
  },
  {
    name: 'tasks-timeline-day',
    path: `/collections/tasks/timeline?date=${timelineStart(todayDate, 'day')}&mode=day`,
    bars: true,
  },
];

test.use({ timezoneId });

function watchErrors(page: Page) {
  const errors: string[] = [];

  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });

  page.on('pageerror', (error) => errors.push(`page: ${error.message}`));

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

    const files = await shootView(page, view.name, {
      path: shots,
      waitFor: view.bars ? '.frog-timeline__bar' : undefined,
    });

    expect(files).toHaveLength(4);

    for (const file of files) expect(existsSync(file)).toBe(true);

    expect(errors).toEqual([]);
  });
}

test('the tasks timeline shows every seeded task in its project band', async ({ page }) => {
  await prepareView(page);
  await page.goto(`/collections/tasks/timeline?date=${timelineStart(todayDate, 'week')}&mode=week`);

  const labels = page.locator('.frog-timeline__band-name');

  await expect(labels).toHaveText(['Website relaunch', 'Mobile app beta', 'Support handbook']);

  const band = (name: string) =>
    page
      .locator('.frog-timeline__track')
      .nth(['Website relaunch', 'Mobile app beta', 'Support handbook'].indexOf(name));

  await expect(band('Website relaunch').locator('.frog-timeline__bar')).toHaveCount(5);
  await expect(band('Mobile app beta').locator('.frog-timeline__bar')).toHaveCount(4);
  await expect(band('Support handbook').locator('.frog-timeline__bar')).toHaveCount(3);

  const audit = page.locator('.frog-timeline__bar', { hasText: 'Run a performance audit' });
  const copy = page.locator('.frog-timeline__bar', { hasText: 'Write the homepage copy' });
  const dayWidth = await page
    .locator('.frog-timeline__track')
    .first()
    .evaluate((track) => track.getBoundingClientRect().width / 56);

  expect(Math.round(((await audit.boundingBox())?.width ?? 0) / dayWidth)).toBe(1);
  expect(Math.round(((await copy.boundingBox())?.width ?? 0) / dayWidth)).toBe(8);
});

test('a bar too short for its title shows the title beside it, clear of other bars', async ({
  page,
}) => {
  await prepareView(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/collections/tasks/timeline?date=${timelineStart(todayDate, 'week')}&mode=week`);

  const audit = page.locator('.frog-timeline__bar', { hasText: 'Run a performance audit' });

  await expect(audit).toHaveAttribute('data-label-outside', 'end');

  const bar = (await audit.boundingBox())!;
  const title = (await audit.locator('.frog-timeline__bar-content').boundingBox())!;

  expect(title.x >= bar.x + bar.width || title.x + title.width <= bar.x).toBe(true);
  expect(title.width).toBeGreaterThan(40);

  const overlaps = await page.locator('.frog-timeline__track').evaluateAll((tracks) =>
    tracks.flatMap((track) => {
      const bars = [...track.querySelectorAll<HTMLElement>('.frog-timeline__bar')];

      return bars.flatMap((bar) => {
        const label = bar.querySelector<HTMLElement>('.frog-timeline__bar-content');

        if (!bar.dataset.labelOutside || !label) return [];

        const box = label.getBoundingClientRect();

        return bars
          .filter((other) => other !== bar)
          .map((other) => other.getBoundingClientRect())
          .filter(
            (other) =>
              other.top < box.bottom &&
              other.bottom > box.top &&
              other.left < box.right &&
              other.right > box.left,
          )
          .map(() => label.textContent);
      });
    }),
  );

  expect(overlaps).toEqual([]);

  for (const name of [
    'Write the homepage copy',
    'Set up redirects',
    'Fix the offline sync crash',
  ]) {
    await expect(page.locator('.frog-timeline__bar', { hasText: name })).not.toHaveAttribute(
      'data-label-outside',
    );
  }
});

const panelShots = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'test-results',
  'asana-panel',
);

const created: number[] = [];
const createdUsers: number[] = [];

const panel = (page: Page) => page.locator('.fb-record-panel');
const bar = (page: Page) => page.locator('.fb-record-panel-header');
const title = (page: Page) => page.locator('.fb-record-panel__layer .fb-record-panel-title__input');
const subtasks = (page: Page) => panel(page).locator('.fb-panel-join');
const footer = (page: Page) => panel(page).locator('.fb-record-panel__footer');
const row = (page: Page, name: string) =>
  panel(page).locator('.fb-record-panel-properties__row', {
    has: page.locator(`#field-${name}, [id^="field-${name}"]`),
  });

type Task = { completed?: boolean; id: number; parent?: number; project?: number; status?: string };

async function findTask(page: Page, name: string) {
  const response = await page.request.get(
    `/api/tasks?where[title][equals]=${encodeURIComponent(name)}&depth=0`,
  );

  const { docs } = (await response.json()) as { docs: Task[] };

  return docs[0];
}

async function readTask(page: Page, id: number) {
  return (await (await page.request.get(`/api/tasks/${id}?depth=0`)).json()) as Task;
}

async function createTask(page: Page, data: Record<string, unknown>) {
  const response = await page.request.post('/api/tasks', { data });
  expect(response.ok()).toBe(true);
  const { doc } = (await response.json()) as { doc: Task };
  created.push(doc.id);

  return doc;
}

async function openTask(page: Page, id: number, name: string, view = '') {
  await page.goto(`/collections/tasks${view}?record=${id}`);
  await expect(title(page)).toHaveValue(name);
}

async function shootPanel(page: Page, caption: string) {
  const clip = (await panel(page).boundingBox())!;
  await page.screenshot({ clip, path: path.join(panelShots, `${caption}.png`) });
}

test.describe('the task panel', () => {
  test.beforeEach(async ({ page }) => {
    await prepareView(page);
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test.afterEach(async ({ page }) => {
    for (const id of created.splice(0).reverse()) {
      await page.request.delete(`/api/tasks/${id}?trash=true`);
    }

    for (const id of createdUsers.splice(0)) await page.request.delete(`/api/users/${id}`);
  });

  test('a seeded task opens like Asana’s, and a subtask opens in place with a way back', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    const task = await findTask(page, 'Design the pricing page');

    await page.setViewportSize({ width: 1440, height: 1500 });

    await openTask(page, task.id, 'Design the pricing page', '/board');
    await expect(bar(page).getByRole('button', { name: 'Mark complete' })).toBeVisible();
    await expect(panel(page).locator('#field-completed')).toHaveCount(0);
    await expect(panel(page).locator('.fb-record-panel-properties__row label')).toHaveText([
      'Assignee',
      'Start Date',
      'Due Date',
      /^Project/,
      'Status',
      'Priority',
    ]);
    await expect(row(page, 'startDate').locator('#field-startDate')).toHaveText('Jun 11');
    await expect(row(page, 'dueDate').locator('#field-dueDate')).toHaveText('Jun 17');
    await expect(
      panel(page).locator('.relationship--single-value__drawer-toggler:not(.fb-panel-open)'),
    ).toHaveCount(0);
    await expect(
      row(page, 'assignee').locator('.relationship--single-value__drawer-toggler'),
    ).toHaveCount(0);
    await expect(
      panel(page).locator(
        ':is(#field-parent, #field-number, #field-key, #field-startDate, .file-field__upload):visible',
      ),
    ).toHaveCount(1);
    await expect(
      panel(page).locator('label:visible', { hasText: /^(Parent|Number|Key)$/ }),
    ).toHaveCount(0);
    await expect(panel(page).locator('#field-description')).toHaveAttribute(
      'placeholder',
      'What is this task about?',
    );
    await expect(subtasks(page).locator('.fb-panel-join__title')).toHaveText([
      'Sketch the plan comparison table',
      'Write the pricing FAQ',
    ]);
    await expect(subtasks(page).getByRole('button', { name: 'Completed' })).toHaveCount(1);
    await expect(panel(page).locator('.fb-panel-upload__file')).toHaveText([
      /pricing-notes(-\d+)?\.txt/,
    ]);
    await expect(panel(page).locator('.fb-pill-tabs')).toBeVisible();
    await expect(panel(page).locator('.fb-comments__item')).toHaveCount(2);
    await expect(
      footer(page).locator('.fb-comments--pinned [contenteditable="true"]'),
    ).toBeVisible();
    await expect(panel(page).locator('.fb-pill-tabs')).toBeInViewport();
    await shootPanel(page, '00-baseline-open-task');

    await row(page, 'dueDate').locator('#field-dueDate').hover();
    await shootPanel(page, '03-hover-due-date');

    await row(page, 'status').locator('#field-status').click();
    await expect(page.locator('.fb-option-menu')).toBeVisible();
    await shootPanel(page, '04-edit-priority-dropdown');
    await page.keyboard.press('Escape');

    await subtasks(page).getByRole('button', { name: 'Write the pricing FAQ' }).click();
    await expect(title(page)).toHaveValue('Write the pricing FAQ');
    await expect(row(page, 'project')).toHaveCount(0);

    const back = bar(page).getByRole('button', { name: 'Back to Design the pricing page' });
    await expect(back).toHaveText('Design the pricing page');
    expect(
      await back
        .locator('.fb-side-panel-bar__back-label')
        .evaluate((label) => label.scrollWidth <= label.clientWidth),
    ).toBe(true);

    await shootPanel(page, '05-subtask-back-link');
    await back.click();
    await expect(title(page)).toHaveValue('Design the pricing page');
    expect(errors).toEqual([]);
  });

  test('the Project chip’s arrow opens the project over the task, and Back returns', async ({
    page,
  }) => {
    const task = await findTask(page, 'Design the pricing page');

    await openTask(page, task.id, 'Design the pricing page');
    await row(page, 'project').hover();

    const open = row(page, 'project').getByRole('button', { name: 'Open Website relaunch' });

    await expect(open).toBeVisible();
    await expect(open).toHaveClass(/fb-panel-open/);
    await expect(open.locator('svg')).toBeHidden();

    await open.click();
    await expect(title(page)).toHaveValue('Website relaunch');

    const back = bar(page).getByRole('button', { name: 'Back to Design the pricing page' });

    await expect(back).toBeVisible();
    await back.click();
    await expect(title(page)).toHaveValue('Design the pricing page');
  });

  test('Delete moves the task to the trash with no dialog, and Undo brings it back', async ({
    page,
  }) => {
    const parent = await findTask(page, 'Design the pricing page');
    const task = await createTask(page, { title: 'Trash this task', project: parent.project });

    await openTask(page, task.id, 'Trash this task');
    await panel(page).getByRole('button', { name: 'More options' }).click();
    await page.locator('#action-panel-delete').click();

    await expect(page.locator('#fb-record-panel-delete-tasks')).toHaveCount(0);
    await expect(panel(page)).toHaveCount(0);
    await expect
      .poll(async () => (await page.request.get(`/api/tasks/${task.id}`)).status())
      .toBe(404);
    await expect(
      page.getByRole('navigation', { name: 'Collection views' }).getByRole('link', {
        name: 'Trash',
      }),
    ).toBeVisible();

    const toast = page.locator('.payload-toast-item.fb-undo-toast', { hasText: 'Task deleted' });

    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect(title(page)).toHaveValue('Trash this task');
    await expect
      .poll(async () => {
        const response = await page.request.get(`/api/tasks/${task.id}?depth=0`);

        return (
          response.ok() && (((await response.json()) as { deletedAt?: null }).deletedAt ?? null)
        );
      })
      .toBeNull();

    await bar(page).getByRole('button', { name: 'Close' }).click();
    await expect(panel(page)).toHaveCount(0);
  });

  test('a subtask edited while its parent is in the trash is back under it when the parent returns', async ({
    page,
  }) => {
    const ref = await findTask(page, 'Design the pricing page');
    const parent = await createTask(page, { title: 'Trash this parent', project: ref.project });
    const child = await createTask(page, { title: 'Keep this subtask', parent: parent.id });

    await openTask(page, parent.id, 'Trash this parent');
    await panel(page).getByRole('button', { name: 'More options' }).click();
    await page.locator('#action-panel-delete').click();
    await expect(panel(page)).toHaveCount(0);

    await openTask(page, child.id, 'Keep this subtask');
    await title(page).fill('Keep this subtask edited');
    await bar(page).locator('.fb-record-panel-header__save').click();
    await expect.poll(async () => (await readTask(page, child.id)).parent).toBe(parent.id);
    await expect(page.locator('.payload-toast-item', { hasText: /error|invalid/i })).toHaveCount(0);

    await page.request.patch(`/api/tasks/${parent.id}?trash=true`, { data: { deletedAt: null } });
    await openTask(page, parent.id, 'Trash this parent');

    await expect(subtasks(page).locator('.fb-panel-join__title')).toHaveText([
      'Keep this subtask edited',
    ]);
  });

  test('a sub-subtask links back to its parent by title', async ({ page }) => {
    const top = await findTask(page, 'Design the pricing page');
    const faq = await findTask(page, 'Write the pricing FAQ');
    await createTask(page, { parent: faq.id, project: top.project, title: 'Check the FAQ links' });

    await openTask(page, top.id, 'Design the pricing page');
    await subtasks(page).getByRole('button', { name: 'Write the pricing FAQ' }).click();
    await expect(title(page)).toHaveValue('Write the pricing FAQ');
    await subtasks(page).getByRole('button', { name: 'Check the FAQ links' }).click();
    await expect(title(page)).toHaveValue('Check the FAQ links');

    await expect(
      bar(page).getByRole('button', { name: 'Back to Write the pricing FAQ' }),
    ).toBeVisible();
  });

  test('a subtask opened from the list links back to its parent, with no Project row', async ({
    page,
  }) => {
    const subtask = await findTask(page, 'Write the pricing FAQ');

    await openTask(page, subtask.id, 'Write the pricing FAQ');
    await expect(row(page, 'project')).toHaveCount(0);
    await expect(panel(page).locator('.fb-record-panel-properties__row:visible')).toHaveCount(5);
    await expect(panel(page).locator('.field-label .required:visible')).toHaveCount(0);

    await bar(page).getByRole('button', { name: 'Back to Design the pricing page' }).click();
    await expect(title(page)).toHaveValue('Design the pricing page');
    await expect(bar(page).getByRole('button', { name: /^Back to/ })).toHaveCount(0);
  });

  test('+ adds a subtask inline in the parent’s project, and its check saves completed', async ({
    page,
  }) => {
    const parent = await findTask(page, 'Design the pricing page');

    await openTask(page, parent.id, 'Design the pricing page');
    await subtasks(page).getByRole('button', { name: 'Add task' }).click();

    const draft = subtasks(page).getByRole('textbox', { name: 'New task name' });
    await expect(draft).toBeFocused();
    const { totalDocs } = (await (await page.request.get('/api/tasks?limit=1')).json()) as {
      totalDocs: number;
    };

    await draft.fill('Price the add-ons');
    await draft.press('Enter');

    const added = subtasks(page).locator('.fb-panel-join__row', { hasText: 'Price the add-ons' });
    await expect(added).toBeVisible();
    await expect(draft).toHaveValue('');
    await expect(draft).toBeFocused();
    await expect(title(page)).toHaveValue('Design the pricing page');
    expect(Number(new URL(page.url()).searchParams.get('record'))).toBe(parent.id);
    await expect(page.locator('.collection-list')).toContainText(`of ${totalDocs + 1} items`);
    await expect(page.locator('.app-header__step-nav')).toHaveText('Tasks');

    await draft.press('Escape');
    await expect(draft).toHaveCount(0);
    await expect(panel(page)).toBeVisible();

    const subtask = await findTask(page, 'Price the add-ons');
    created.push(subtask.id);
    expect(subtask).toMatchObject({ parent: parent.id, project: parent.project });

    await added.getByRole('button', { name: 'Mark complete' }).click();
    await expect(added.getByRole('button', { name: 'Completed' })).toBeVisible();
    await expect.poll(async () => readTask(page, subtask.id)).toMatchObject({ completed: true });
  });

  test('Attachments + uploads a file to the task, and × removes it', async ({ page }) => {
    const parent = await findTask(page, 'Design the pricing page');
    const task = await createTask(page, { title: 'Collect the logos', project: parent.project });
    const section = panel(page).locator('.fb-panel-upload');

    await openTask(page, task.id, 'Collect the logos');

    for (const [name, placeholder] of [
      ['startDate', 'No start date'],
      ['dueDate', 'No due date'],
    ]) {
      await expect(row(page, name).locator(`#field-${name}`)).toHaveText(placeholder);
    }

    await expect(section.locator('.fb-panel-section__heading')).toHaveText('Attachments');
    await expect(section.locator('.fb-panel-upload__file')).toHaveCount(0);

    const chooser = page.waitForEvent('filechooser');
    await section.getByRole('button', { name: 'Add file' }).click();

    await (
      await chooser
    ).setFiles({ name: 'logo-sheet.txt', mimeType: 'text/plain', buffer: Buffer.from('logos') });

    const file = section.locator('.fb-panel-upload__file', { hasText: /logo-sheet(-\d+)?\.txt/ });
    await expect(file).toBeVisible();
    await expect
      .poll(
        async () => ((await readTask(page, task.id)) as { attachments?: unknown[] }).attachments,
      )
      .toHaveLength(1);

    const remove = file.getByRole('button', { name: /^Remove logo-sheet/ });

    await expect(async () => {
      await file.hover();
      await remove.click({ timeout: 2_000 });
    }).toPass();
    await expect(section.locator('.fb-panel-upload__file')).toHaveCount(0);
    await expect
      .poll(
        async () => ((await readTask(page, task.id)) as { attachments?: unknown[] }).attachments,
      )
      .toEqual([]);
  });

  test('a member who can’t edit the task gets no attachment + or remove', async ({
    browser,
    page,
  }) => {
    const email = `member-${Date.now()}@example.com`;
    const made = await page.request.post('/api/users', {
      data: { email, password: 'frogbot-test', roles: ['member'] },
    });

    expect(made.ok()).toBe(true);

    const { doc: user } = (await made.json()) as { doc: { id: number } };

    createdUsers.push(user.id);

    const task = await findTask(page, 'Design the pricing page');
    const context = await browser.newContext({
      storageState: { cookies: [], origins: [] },
      timezoneId,
    });

    const member = await context.newPage();
    const login = await member.request.post('/api/users/login', {
      data: { email, password: 'frogbot-test' },
    });

    expect(login.ok()).toBe(true);
    expect((await member.request.patch(`/api/tasks/${task.id}`, { data: {} })).status()).toBe(403);

    await openTask(member, task.id, 'Design the pricing page');

    const section = panel(member).locator('.fb-panel-upload');

    await expect(section.locator('.fb-panel-upload__file')).toHaveCount(1);
    await expect(section.getByRole('button', { name: 'Add file' })).toHaveCount(0);
    await expect(section.getByRole('button', { name: /^Remove/ })).toHaveCount(0);
    await context.close();
  });

  test('the pinned box stays put while the task scrolls, and a post shows in the tab', async ({
    page,
  }) => {
    const parent = await findTask(page, 'Design the pricing page');
    const task = await createTask(page, {
      title: 'Plan the launch email',
      project: parent.project,
      description: 'Line\n'.repeat(80),
    });

    await page.setViewportSize({ width: 1280, height: 600 });
    await openTask(page, task.id, 'Plan the launch email');

    const pinned = footer(page).locator('.fb-comments--pinned');
    await expect(pinned).toBeVisible();
    expect((await pinned.boundingBox())!.height).toBeLessThan(60);
    await expect(panel(page).locator('.fb-record-panel__body .fb-comments__box')).toHaveCount(0);

    const before = (await pinned.boundingBox())!;

    await panel(page)
      .locator('.fb-record-panel__body')
      .evaluate((body) => body.scrollTo({ top: body.scrollHeight }));

    await expect(title(page)).not.toBeInViewport();
    expect((await pinned.boundingBox())!.y).toBe(before.y);

    const complete = bar(page).getByRole('button', { name: 'Mark complete' });
    await expect(complete).toHaveClass(/__complete--compact/);
    await expect(complete.locator('.fb-record-panel-header__complete-label')).toBeHidden();
    await expect(bar(page).locator('.fb-side-panel-bar__title')).toHaveText(
      'Plan the launch email',
    );

    const editor = pinned.locator('[contenteditable="true"]');
    const send = pinned.getByRole('button', { name: 'Comment' });

    expect((await pinned.boundingBox())!.height).toBeLessThan(60);
    await expect(send).toBeDisabled();
    await expect(editor).toBeVisible();
    await shootPanel(page, '07-scrolled-compact-complete');
    await editor.click();
    await page.keyboard.type('Draft is in the doc.');
    await expect(pinned.locator('.ContentEditable__keyboard-hint')).toBeHidden();
    await expect(pinned.locator('.add-block-menu, .insert-paragraph-at-end')).toHaveCount(0);

    const box = (await pinned.locator('.fb-comments__editor--compact').boundingBox())!;
    const button = (await send.boundingBox())!;
    expect(button.x + button.width).toBeLessThanOrEqual(box.x + box.width);
    expect(button.y + button.height).toBeLessThanOrEqual(box.y + box.height);

    await send.click();

    await expect(
      panel(page).locator('.fb-record-panel__body .fb-comments__item', {
        hasText: 'Draft is in the doc.',
      }),
    ).toBeVisible();
    await expect(panel(page).locator('.fb-comments__box')).toHaveCount(1);
  });

  test('Mark complete shows Completed, offers Undo and leaves the status and column alone', async ({
    page,
  }) => {
    const parent = await findTask(page, 'Design the pricing page');
    const task = await createTask(page, {
      title: 'Book the launch review',
      project: parent.project,
      status: 'in-progress',
    });

    const column = (label: string) =>
      page.locator('.frog-board__column', {
        has: page.locator('.frog-board__column-header', { hasText: label }),
      });

    await openTask(page, task.id, 'Book the launch review', '/board');

    await expect(
      column('In progress').locator('.frog-board__card', { hasText: 'Book the launch review' }),
    ).toBeVisible();

    const complete = bar(page).locator('.fb-side-panel-bar__lead').getByRole('button', {
      name: 'Mark complete',
    });

    const close = bar(page).getByRole('button', { name: 'Close' });
    expect((await complete.boundingBox())!.x).toBeLessThan((await close.boundingBox())!.x);

    await complete.click();
    await expect(bar(page).getByRole('button', { name: 'Completed' })).toBeVisible();

    const undo = page.locator('.payload-toast-item.fb-undo-toast', { hasText: 'Task completed' });

    await expect(undo).toBeVisible();
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(1);
    await expect
      .poll(async () => readTask(page, task.id))
      .toMatchObject({ completed: true, status: 'in-progress' });
    await expect(
      column('In progress').locator('.frog-board__card', { hasText: 'Book the launch review' }),
    ).toBeVisible();
    await expect(row(page, 'status').locator('#field-status')).toHaveText('In progress');
    await shootPanel(page, '06-completed-task-full');

    await undo.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(async () => (await readTask(page, task.id)).completed).toBe(false);
    await expect(complete).toBeVisible();
  });

  test('an unsaved edit hides Mark complete until Save, so completing never saves it', async ({
    page,
  }) => {
    const parent = await findTask(page, 'Design the pricing page');
    const task = await createTask(page, { title: 'Check the copy', project: parent.project });

    await openTask(page, task.id, 'Check the copy');
    await title(page).fill('');
    await expect(bar(page).getByRole('button', { name: 'Save' })).toBeVisible();
    await expect(bar(page).locator('.fb-side-panel-bar__lead')).toHaveCount(0);

    await title(page).fill('Check the copy');
    await bar(page).getByRole('button', { name: 'Save' }).click();
    await expect(bar(page).getByRole('button', { name: 'Mark complete' })).toBeVisible();
    expect(await readTask(page, task.id)).toMatchObject({ completed: false });
  });

  test('Mark complete shows its whole focus ring in the lead slot', async ({ page }) => {
    const task = await findTask(page, 'Design the pricing page');
    await openTask(page, task.id, 'Design the pricing page');
    const complete = bar(page).locator('.fb-side-panel-bar__lead button');
    await expect(complete).toBeVisible();
    await complete.focus();

    const geometry = await complete.evaluate((button) => {
      const style = getComputedStyle(button);
      const ring =
        style.outlineStyle === 'none'
          ? 0
          : parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);

      const box = button.getBoundingClientRect();
      const start = button.closest('.fb-side-panel-bar__start')!;
      const clip = start.getBoundingClientRect();

      return {
        clipBottom: clip.bottom,
        clipLeft: clip.left,
        clipTop: clip.top,
        focusVisible: button.matches(':focus-visible'),
        overflow: getComputedStyle(start).overflow,
        ring,
        ringBottom: box.bottom + ring,
        ringLeft: box.left - ring,
        ringTop: box.top - ring,
      };
    });

    expect(geometry.focusVisible).toBe(true);
    expect(geometry.ring).toBeGreaterThan(0);
    expect(geometry.overflow).toBe('hidden');
    expect(geometry.ringLeft).toBeGreaterThanOrEqual(geometry.clipLeft);
    expect(geometry.ringTop).toBeGreaterThanOrEqual(geometry.clipTop);
    expect(geometry.ringBottom).toBeLessThanOrEqual(geometry.clipBottom);
  });

  test('shoots the open task in light and dark, wide and narrow', async ({ page }) => {
    test.setTimeout(60_000);

    const task = await findTask(page, 'Design the pricing page');

    for (const theme of themes) {
      await setAdminTheme(page, theme);

      for (const viewport of [
        { width: 1280, height: 1400 },
        { width: 375, height: 1400 },
      ]) {
        await page.setViewportSize(viewport);
        await openTask(page, task.id, 'Design the pricing page');
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(panel(page).locator('.fb-comments__item')).toHaveCount(2);
        await expect(row(page, 'dueDate').locator('#field-dueDate')).toHaveText('Jun 17');
        await expect(panel(page).locator('.fb-panel-upload__file')).toHaveCount(1);
        await shootPanel(page, `panel-${theme}-${viewport.width}`);
      }
    }
  });
});

const homeShots = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'test-results',
  'asana-home',
);

test.describe('views and shell', () => {
  const restore: Task[] = [];

  test.afterEach(async ({ page }) => {
    for (const task of restore.splice(0)) {
      await page.request.patch(`/api/tasks/${task.id}`, {
        data: { completed: task.completed, status: task.status },
      });
    }

    await page.request.delete('/api/payload-preferences/dashboard-layout');
  });

  test('the dashboard opens on a greeting, My tasks and Projects, with no collection cards', async ({
    page,
  }) => {
    const errors = watchErrors(page);

    await prepareView(page);
    await page.goto('/');

    await expect(page.locator('.fb-welcome__heading')).toHaveText(
      /^Good (morning|afternoon|evening), Browser$/,
    );
    await expect(page.locator('.fb-query-widget').getByText('My tasks')).toBeVisible();
    await expect(page.locator('.fb-query-widget .fb-list > li').first()).toBeVisible();
    await expect(projectRow(page, 'Website relaunch')).toBeVisible();
    await expect(
      page.locator('.asana-projects').getByRole('link', { name: 'New project' }),
    ).toBeVisible();
    await expect(
      page.locator('.collections, .activity-widget, .widget-wrapper:has(.collections)'),
    ).toHaveCount(0);
    await expect(page.locator('.welcome-widget')).toHaveCount(0);

    for (const colorScheme of themes) {
      await setAdminTheme(page, colorScheme);
      await page.emulateMedia({ colorScheme });
      await page.reload();

      for (const width of [1280, 375]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(page.locator('.fb-welcome__heading')).toContainText('Good');
        await expect(page.locator('.asana-projects .fb-list__item').last()).toBeVisible();

        await page.screenshot({
          animations: 'disabled',
          fullPage: true,
          path: path.join(homeShots, `home-${colorScheme}-${width}.png`),
        });
      }
    }

    expect(errors).toEqual([]);
  });

  test('dashboard rows keep the project beside the title and line their facts up in columns', async ({
    page,
  }) => {
    await prepareView(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('/');

    const rows = page.locator('.fb-query-widget .fb-list__item');

    await expect(rows.first()).toBeVisible();
    await expect(rows.first().locator('.fb-query-widget__context')).toBeVisible();

    const layout = await rows.evaluateAll((items) =>
      items.map((item) => {
        const box = (selector: string) => item.querySelector(selector)?.getBoundingClientRect();

        return {
          context: box('.fb-query-widget__context'),
          date: box('.fb-query-widget__date'),
          status: box('.fb-query-widget__fact--select'),
          title: box('.fb-query-widget__title'),
        };
      }),
    );

    for (const row of layout) {
      expect(row.context!.left - row.title!.right).toBeLessThan(16);
      expect(row.date!.width).toBeGreaterThanOrEqual(71);
    }

    expect(new Set(layout.map((row) => Math.round(row.status!.left))).size).toBe(1);
    expect(new Set(layout.map((row) => Math.round(row.date!.right))).size).toBe(1);

    await page.setViewportSize({ width: 2560, height: 1200 });

    const dashboard = await page.locator('.dashboard').evaluate((element) => {
      const style = getComputedStyle(element);

      return element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    });

    expect(dashboard).toBeLessThanOrEqual(1200);

    await page.setViewportSize({ width: 390, height: 844 });

    const phone = await rows.evaluateAll((items) =>
      items.map((item) => ({
        height: item.getBoundingClientRect().height,
        meta: item.querySelector('.fb-list__meta')!.getBoundingClientRect().left,
        title: item.querySelector('.fb-list__title')!.getBoundingClientRect().left,
      })),
    );

    for (const row of phone) {
      expect(row.height).toBeLessThanOrEqual(56);
      expect(Math.abs(row.meta - row.title)).toBeLessThan(1);
    }

    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });

  test('a saved layout’s data.fields picks the row facts', async ({ page }) => {
    await prepareView(page);

    const rows = page.locator('.fb-query-widget .fb-list__item');
    const layout = (fields: string[]) =>
      page.request.post('/api/payload-preferences/dashboard-layout', {
        data: {
          value: {
            layouts: [
              {
                id: 'collection-query-0',
                data: {
                  title: 'Picked facts',
                  relatedCollection: 'tasks',
                  sortField: 'dueDate',
                  sortDirection: 'asc',
                  limit: 8,
                  fields,
                },
                maxWidth: 'full',
                minWidth: 'x-small',
                width: 'large',
              },
            ],
          },
        },
      });

    await page.setViewportSize({ width: 1600, height: 1000 });

    expect((await layout(['status'])).ok()).toBe(true);
    await page.goto('/');
    await expect(page.locator('.fb-query-widget').getByText('Picked facts')).toBeVisible();
    await expect(rows.first().locator('.fb-query-widget__fact--select')).toBeVisible();
    await expect(page.locator('.fb-query-widget__context')).toHaveCount(0);

    expect((await layout(['project'])).ok()).toBe(true);
    await page.reload();
    await expect(rows.first().locator('.fb-query-widget__context')).toBeVisible();
    await expect(page.locator('.fb-query-widget__fact--select')).toHaveCount(0);
  });

  test('dashboard rows stay on one line in a widget 480px wide and up', async ({ page }) => {
    await prepareView(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('/');

    const rows = page.locator('.fb-query-widget .fb-list__item');

    await expect(rows.first().locator('.fb-query-widget__context')).toBeVisible();

    for (const width of [480, 500, 540, 600]) {
      await page.locator('.fb-query-widget__content').evaluate((element, w) => {
        element.style.boxSizing = 'content-box';
        element.style.width = `${w}px`;
      }, width);

      const measured = await rows.evaluateAll((items) =>
        items.map((item) => ({
          height: item.getBoundingClientRect().height,
          meta: item.querySelector('.fb-list__meta')!.getBoundingClientRect().top,
          title: item.querySelector('.fb-list__title')!.getBoundingClientRect().top,
        })),
      );

      for (const row of measured) {
        expect(row.height, `${width}px`).toBeLessThanOrEqual(40);
        expect(row.meta - row.title, `${width}px`).toBeLessThanOrEqual(8);
      }
    }
  });

  test('the Projects widget lists each project with open and overdue counts and a progress bar', async ({
    page,
  }) => {
    await prepareView(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');

    for (const name of ['Website relaunch', 'Mobile app beta', 'Support handbook']) {
      const row = projectRow(page, name);

      await expect(row).toBeVisible();
      await expect(row.locator('.fb-list__meta')).toContainText(/\d+ open/);
      await expect(row.getByRole('meter')).toBeVisible();
    }

    const overdue = page.locator('.asana-projects__overdue').first();

    await expect(overdue).toHaveText(/^\d+ overdue$/);

    const [color, danger] = await overdue.evaluate((element) => {
      const probe = document.createElement('span');

      probe.style.color = 'var(--color-text-danger)';
      element.append(probe);
      const colors = [getComputedStyle(element).color, getComputedStyle(probe).color];

      probe.remove();

      return colors;
    });

    expect(color).toBe(danger);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(projectRow(page, 'Website relaunch')).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });

  test('board cards show an avatar and a short date with no captions, in fixed 272px columns', async ({
    page,
  }) => {
    await prepareView(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/collections/tasks/board');

    const card = page.locator('.frog-board__card', { hasText: 'Write the homepage copy' });

    await expect(card.locator('.fb-card__meta .fb-card__avatar')).toHaveCount(1);
    await expect(card.locator('.fb-card__avatar')).toHaveAttribute('aria-label', 'Browser Tester');
    await expect(card.locator('.fb-card__meta')).toHaveText(/^BT[A-Z][a-z]{2} \d{1,2}$/);
    await expect(page.locator('.frog-board .fb-card__field-label')).toHaveCount(0);

    for (const box of await page
      .locator('.frog-board__column')
      .evaluateAll((columns) => columns.map((column) => column.getBoundingClientRect().width))) {
      expect(box).toBeCloseTo(272, 0);
    }

    await page.setViewportSize({ width: 1600, height: 1000 });

    for (const box of await page
      .locator('.frog-board__column')
      .evaluateAll((columns) => columns.map((column) => column.getBoundingClientRect().width))) {
      expect(box).toBeCloseTo(272, 0);
    }
  });

  test('the header "+" adds a card at the top, in the project the filter names', async ({
    page,
  }) => {
    const projects = (await (
      await page.request.get('/api/projects?where[name][equals]=Website%20relaunch&depth=0')
    ).json()) as { docs: { id: number }[] };

    const project = projects.docs[0].id;

    await prepareView(page);

    await page.goto(
      `/collections/tasks/board?groupBy=status&sort=_order&where[or][0][and][0][project][equals]=${project}`,
    );

    const todo = page.locator('.frog-board__column', {
      has: page.locator('.frog-board__column-header', { hasText: 'To do' }),
    });

    await todo.locator('.frog-board__column-header').hover();
    await todo.getByRole('button', { name: 'Add to To do' }).click();
    await page.keyboard.type('Ship it from the top');
    await page.keyboard.press('Enter');

    await expect(todo.locator('.frog-board__inline-input').last()).toBeFocused();
    await expect(todo.locator('.frog-board__card:not(.frog-board__inline)').first()).toContainText(
      'Ship it from the top',
    );

    const task = await findTask(page, 'Ship it from the top');

    expect(task).toMatchObject({ project, status: 'todo' });
    await page.request.delete(`/api/tasks/${task.id}`);

    for (const key of ['collection-tasks', 'collection-tasks-view-board']) {
      await page.request.delete(`/api/payload-preferences/${key}`);
    }
  });

  test('a list row’s check circle completes the task, and the list shows one sort arrow', async ({
    page,
  }) => {
    const task = await findTask(page, 'Write the homepage copy');

    restore.push(task);
    await page.request.patch(`/api/tasks/${task.id}`, { data: { completed: false } });
    await prepareView(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/collections/tasks');

    const row = page.locator('tbody > tr', { hasText: 'Write the homepage copy' });
    const check = row.locator('td.cell-title .fb-done-check');

    await expect(check).toHaveAttribute('aria-pressed', 'false');
    await check.click();
    await expect(row).toHaveAttribute('data-done', '');
    await expect.poll(async () => (await readTask(page, task.id)).completed).toBe(true);
    await expect(page.locator('.fb-record-panel')).toHaveCount(0);

    await row.locator('td.cell-title .fb-done-check').click();
    await expect.poll(async () => (await readTask(page, task.id)).completed).toBe(false);

    const visibleArrows = await page
      .locator('thead .sort-column__button')
      .evaluateAll(
        (buttons) => buttons.filter((button) => getComputedStyle(button).opacity !== '0').length,
      );

    expect(visibleArrows).toBeLessThanOrEqual(1);
  });

  test('a list Status cell edits in place, and the title still opens the task', async ({
    page,
  }) => {
    const task = await findTask(page, 'Write the homepage copy');

    restore.push(task);
    await page.request.patch(`/api/tasks/${task.id}`, { data: { status: 'todo' } });
    await page.request.delete('/api/payload-preferences/collection-tasks-view-list');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/collections/tasks');

    const row = page.locator('tbody > tr', { hasText: 'Write the homepage copy' });
    const status = row.locator('td.cell-status');

    await expect(status).toHaveAttribute('data-cell-edit');
    await status.click();
    await expect(page.locator('.fb-option-menu')).toBeVisible();
    await expect(page.locator('.fb-record-panel')).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get('record')).toBeNull();

    await page.locator('.fb-option-menu').getByRole('option', { name: 'In review' }).click();
    await expect.poll(async () => (await readTask(page, task.id)).status).toBe('in-review');
    await expect(status).toContainText('In review');

    await row
      .locator('td.cell-title')
      .getByText('Write the homepage copy', { exact: true })
      .click();

    await expect(title(page)).toHaveValue('Write the homepage copy');
  });

  test('a completed task’s checkmark sits on its timeline bar, beside its title', async ({
    page,
  }) => {
    const task = await findTask(page, 'Write the homepage copy');

    restore.push(task);
    await page.request.patch(`/api/tasks/${task.id}`, { data: { completed: true } });
    await prepareView(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.goto(
      `/collections/tasks/timeline?date=${timelineStart(todayDate, 'week')}&mode=week`,
    );

    const bar = page.locator('.frog-timeline__bar', { hasText: 'Write the homepage copy' });
    const icon = (await bar.locator('.fb-record__done-icon').boundingBox())!;
    const text = (await bar.locator('.collection-timeline__title-text').boundingBox())!;
    const box = (await bar.boundingBox())!;

    expect(icon.y).toBeGreaterThanOrEqual(box.y);
    expect(icon.y + icon.height).toBeLessThanOrEqual(box.y + box.height);
    expect(icon.x + icon.width).toBeLessThanOrEqual(text.x);
  });

  test('the sidebar lists Projects and Tasks first, and system collections under System', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/collections/tasks');

    const group = page.locator('.frogbot-collections-section__group', {
      has: page.locator('.frogbot-collections-section__group-label', { hasText: /^System$/ }),
    });

    await expect(group).toContainText('Audit Logs');
    await expect(group).toContainText('Comments');
    await expect(group).not.toContainText('Tasks');

    const labels = await page
      .locator('.frogbot-collections-section__group-label')
      .allTextContents();

    expect(labels.at(-1)).toBe('System');
  });
});

test.describe('a member', () => {
  const users: number[] = [];
  const restore: Task[] = [];

  test.afterEach(async ({ page }) => {
    for (const id of users.splice(0)) await page.request.delete(`/api/users/${id}`);

    for (const task of restore.splice(0)) {
      await page.request.patch(`/api/tasks/${task.id}`, { data: { completed: task.completed } });
    }
  });

  test('a member’s list check is read-only on someone else’s task', async ({ browser, page }) => {
    const email = `member-${Date.now()}@example.com`;
    const made = await page.request.post('/api/users', {
      data: { email, password: 'frogbot-test', roles: ['member'] },
    });

    const { doc: user } = (await made.json()) as { doc: { id: number } };

    users.push(user.id);

    const task = await findTask(page, 'Write the homepage copy');

    restore.push(task);
    await page.request.patch(`/api/tasks/${task.id}`, { data: { completed: false } });

    const context = await browser.newContext({
      storageState: { cookies: [], origins: [] },
      timezoneId,
    });

    const member = await context.newPage();

    await member.request.post('/api/users/login', { data: { email, password: 'frogbot-test' } });
    await member.setViewportSize({ width: 1440, height: 900 });
    await member.goto('/collections/tasks');

    const row = member.locator('tbody > tr', { hasText: 'Write the homepage copy' });
    const check = row.locator('td.cell-title .fb-done-check');

    expect((await member.request.patch(`/api/tasks/${task.id}`, { data: {} })).status()).toBe(403);
    await expect(check).toBeVisible();
    await expect(check).toBeDisabled();
    await expect(check).toHaveAttribute('aria-pressed', 'false');
    await context.close();
  });

  test('a member’s Home has no New project, and a project row opens only its tasks', async ({
    browser,
    page,
  }) => {
    const email = `member-${Date.now()}@example.com`;
    const made = await page.request.post('/api/users', {
      data: { email, password: 'frogbot-test', roles: ['member'] },
    });

    const { doc: user } = (await made.json()) as { doc: { id: number } };

    users.push(user.id);

    const context = await browser.newContext({
      storageState: { cookies: [], origins: [] },
      timezoneId,
    });

    const member = await context.newPage();

    await member.request.post('/api/users/login', { data: { email, password: 'frogbot-test' } });
    await member.setViewportSize({ width: 1440, height: 900 });
    await member.goto('/');

    await expect(projectRow(member, 'Website relaunch')).toBeVisible();
    await expect(
      member.locator('.asana-projects').getByRole('link', { name: 'New project' }),
    ).toHaveCount(0);
    await expect(member.locator('.fb-query-widget .fb-list > li')).toHaveCount(0);
    await context.close();

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await projectRow(page, 'Website relaunch').locator('.fb-list__link').click();
    await expect(page).toHaveURL(/where/);
    await expect(page.locator('tbody > tr').first()).toBeVisible();
    await expect
      .poll(
        async () => [
          ...new Set(
            (await page.locator('tbody td.cell-project').allTextContents()).map((p) => p.trim()),
          ),
        ],
        { timeout: 15000 },
      )
      .toEqual(['Website relaunch']);
  });
});

test.describe('the tasks timeline', () => {
  const timelineUrl = (mode = 'week') =>
    `/collections/tasks/timeline?date=${timelineStart(todayDate, mode)}&mode=${mode}`;

  test.beforeEach(async ({ page }) => {
    await forgetViewSetup(page, 'tasks', 'timeline');
  });

  test.afterEach(async ({ page }) => {
    await forgetViewSetup(page, 'tasks', 'timeline');
  });

  test('an In progress bar draws in the blue of its pill, not the green of Done', async ({
    page,
  }) => {
    for (const theme of themes) {
      await setAdminTheme(page, theme);
      await page.goto(timelineUrl());
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      const inProgress = await findTask(page, 'Add push notifications');
      const done = await findTask(page, 'Build the sign-in screen');

      expect([inProgress.status, done.status]).toEqual(['in-progress', 'done']);

      const border = (id: number) =>
        page
          .locator(`.frog-timeline__bar[data-record-id="${id}"]`)
          .evaluate((element) => getComputedStyle(element).borderLeftColor);

      const blue = await readAdminColor(page, '--special-multiplayer-blue');

      expect(await border(inProgress.id)).toBe(blue);
      expect(await border(done.id)).not.toBe(blue);
    }
  });

  test('on a phone, a mode switch and Today keep the centre day in view', async ({ page }) => {
    const inView = (selector: string) =>
      page.locator('.frog-timeline__scroll').evaluate((scroll, target) => {
        const box = scroll.getBoundingClientRect();

        return [...document.querySelectorAll(target)].filter((element) => {
          const shown = element.getBoundingClientRect();

          return shown.right > box.left && shown.left < box.right;
        }).length;
      }, selector);

    const mode = page.locator('.frog-calendar__mode-menu');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: timezoneId }).format(new Date());

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/collections/tasks/timeline?date=${today}`);
    await mode.selectOption('week');
    await expect(page).toHaveURL(/mode=week/);
    await expect.poll(() => inView('.frog-timeline__now')).toBeGreaterThan(0);

    await page.getByRole('button', { name: 'Previous' }).click();
    await page.locator('.frog-calendar__today').click();
    await expect.poll(() => inView('.frog-timeline__now')).toBeGreaterThan(0);

    await page.goto(`/collections/tasks/timeline?date=${todayDate}`);
    await mode.selectOption('month');
    await expect(page).toHaveURL(/mode=month/);
    await expect.poll(() => inView('.frog-timeline__bar')).toBeGreaterThan(0);
  });

  test('the hover card names the assignee as the list does', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto(timelineUrl());
    await page.locator('.frog-timeline__bar', { hasText: 'Write the escalation guide' }).hover();

    const assignee = page
      .locator('.collection-timeline__card-field')
      .filter({ has: page.locator('dt', { hasText: 'Assignee' }) })
      .locator('dd');

    await expect(assignee).toHaveText('Browser Tester');
  });

  test('phone header ticks and Today pill are 12px, the pill fits its row, and desktop keeps 11px', async ({
    page,
  }) => {
    const sizes = () =>
      page
        .locator('.frog-timeline__tick, .frog-timeline__now-pill')
        .evaluateAll((nodes) => [...new Set(nodes.map((node) => getComputedStyle(node).fontSize))]);

    const pillFit = () =>
      page.locator('.frog-timeline__now-pill').evaluate((pill) => {
        const box = pill.getBoundingClientRect();
        const scale = pill.parentElement?.getBoundingClientRect();

        return {
          height: box.height,
          inside: Boolean(scale && box.top >= scale.top && box.bottom <= scale.bottom),
          scale: scale?.height,
        };
      });

    await page.setViewportSize({ width: 390, height: 844 });

    for (const mode of ['day', 'week']) {
      await page.goto(timelineUrl(mode));
      await page.locator('.frog-timeline .frog-calendar__today').click();
      await expect(page.locator('.frog-timeline__now-pill')).toBeVisible();
      expect(await sizes(), mode).toEqual(['12px']);
      expect(await pillFit(), mode).toEqual({ height: 18, inside: true, scale: 44 });
    }

    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto(timelineUrl());
    await expect(page.locator('.frog-timeline__tick').first()).toBeVisible();
    expect(await sizes()).toEqual(['11px']);
  });

  test('a timeline with no records yet shows one light row under its header, no empty note', async ({
    page,
  }) => {
    await page.route(
      (url) => url.pathname === '/api/tasks',
      async (route) => {
        const response = await route.fetch();
        const body = (await response.json()) as Record<string, unknown>;

        await route.fulfill({
          json: { ...body, docs: [], hasNextPage: false, totalDocs: 0, totalPages: 0 },
          response,
        });
      },
    );

    await page.goto(timelineUrl('month'));

    await expect(page.locator('.frog-timeline')).toBeVisible();
    await expect(page.locator('.frog-timeline[aria-busy]')).toHaveCount(0);
    await expect(page.locator('.frog-timeline__empty')).toHaveText(/No tasks yet/);
    await expect(page.locator('.fb-view-state__empty, .fb-view-state__pill')).toHaveCount(0);
  });
});
