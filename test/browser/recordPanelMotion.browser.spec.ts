import { expect, type Page, test } from '@playwright/test';

const created: number[] = [];

const panel = (page: Page) => page.locator('.fb-record-panel');
const title = (page: Page) => page.locator('.fb-record-panel__layer .fb-record-panel-title__input');
const layer = (page: Page) => panel(page).locator('.fb-record-panel__layer');

async function todo(page: Page, data: Record<string, unknown>) {
  const response = await page.request.post('/api/todos', { data });
  expect(response.ok()).toBe(true);
  const { doc } = (await response.json()) as { doc: { id: number } };
  created.push(doc.id);

  return doc.id;
}

async function openTodo(page: Page, id: number, name: string) {
  await page.goto(`/collections/todos?record=${id}`);
  await expect(title(page)).toHaveValue(name);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1680, height: 800 });
});

test.afterEach(async ({ page }) => {
  for (const id of created.splice(0).reverse()) await page.request.delete(`/api/todos/${id}`);
});

test('the panel slides in, and slides out before the view takes its width back', async ({
  page,
}) => {
  const id = await todo(page, { title: 'Budget feature' });

  await openTodo(page, id, 'Budget feature');

  const motion = await panel(page).evaluate((node) => {
    const style = getComputedStyle(node);

    return { duration: style.animationDuration, name: style.animationName };
  });

  expect(motion).toEqual({ duration: '0.22s', name: 'fb-record-panel-in' });

  await page.locator('.fb-record-panel').focus();
  await page.keyboard.press('Escape');

  await expect(page.locator('.fb-record-panel[data-phase="closing"]')).toHaveCount(1);
  await expect(page.locator('.collection-view--panel-open')).toHaveCount(1);
  await expect(panel(page)).toHaveCount(0, { timeout: 1000 });
  await expect(page.locator('.collection-view--panel-open')).toHaveCount(0);
});

test('with reduced motion the panel only fades', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const id = await todo(page, { title: 'Budget feature' });

  await openTodo(page, id, 'Budget feature');

  expect(await panel(page).evaluate((node) => getComputedStyle(node).animationName)).toBe(
    'fb-record-panel-fade-in',
  );
});

test('with reduced motion the saving dot stays still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });

  const response = await page.request.post('/api/journal', { data: { title: 'Budget notes' } });
  expect(response.ok()).toBe(true);
  const { doc } = (await response.json()) as { doc: { id: number } };

  await page.goto(`/collections/journal?record=${doc.id}`);
  await expect(title(page)).toHaveValue('Budget notes');

  let release = () => {};

  const released = new Promise<void>((resolve) => {
    release = resolve;
  });

  await page.route('**/api/journal/**', async (route) => {
    if (route.request().method() === 'PATCH') await released;
    await route.continue();
  });

  await title(page).fill('Budget notes, edited');

  const marker = page.locator('.fb-record-panel-header__marker');

  await expect(marker).toHaveText('Saving…');

  expect(await marker.evaluate((node) => getComputedStyle(node, '::before').animationName)).toBe(
    'none',
  );

  release();
  await expect(marker).toHaveText('Saved');
  await page.request.delete(`/api/journal/${doc.id}`);
});

test('a subtask pushes over its parent, and back pops with the reverse slide', async ({ page }) => {
  const parent = await todo(page, { title: 'Budget feature' });

  await todo(page, { parent, title: 'Spec the cap rules' });
  await openTodo(page, parent, 'Budget feature');

  await panel(page)
    .locator('.fb-panel-join')
    .getByRole('button', { name: 'Spec the cap rules' })
    .click();

  await expect(title(page)).toHaveValue('Spec the cap rules');
  await expect(layer(page)).toHaveAttribute('data-nav', 'push');
  await expect(page.locator('#field-title')).toHaveCount(1);

  await page.getByRole('button', { name: 'Back to Budget feature' }).click();

  await expect(title(page)).toHaveValue('Budget feature');
  await expect(layer(page)).toHaveAttribute('data-nav', 'pop');
});

test('opening another record from the view fades the body without sliding', async ({ page }) => {
  const first = await todo(page, { title: 'Budget feature' });
  await todo(page, { title: 'Price the tiers' });

  await openTodo(page, first, 'Budget feature');

  await page
    .locator('.collection-view__view')
    .getByRole('link', { name: 'Price the tiers' })
    .click();

  await expect(title(page)).toHaveValue('Price the tiers');
  await expect(layer(page)).toHaveAttribute('data-nav', 'switch');
});

async function overView(page: Page) {
  const view = (await page.locator('.collection-view__view').boundingBox())!;

  await page.mouse.move(view.x + 40, view.y + 40);
}

test('in a short window, the panel meets the window top once the page header scrolls away', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 470 });

  const id = await todo(page, { title: 'Budget feature' });

  await openTodo(page, id, 'Budget feature');

  const top = await panel(page).boundingBox();
  expect(top!.y).toBeGreaterThan(1);

  await page.locator('.collection-view__view').evaluate((view) => {
    const filler = document.createElement('div');

    filler.style.height = '3000px';
    view.append(filler);
  });

  await overView(page);
  await page.mouse.wheel(0, 800);

  await expect.poll(async () => (await panel(page).boundingBox())!.y).toBeLessThanOrEqual(1);

  await page.mouse.wheel(0, -2000);

  await expect.poll(async () => (await panel(page).boundingBox())!.y).toBe(top!.y);
});

test('on desktop, the panel keeps its place below the page header while the list scrolls', async ({
  page,
}) => {
  const id = await todo(page, { title: 'Budget feature' });

  await openTodo(page, id, 'Budget feature');

  const top = (await panel(page).boundingBox())!.y;

  await page.locator('.collection-view__view').evaluate((view) => {
    const filler = document.createElement('div');

    filler.style.height = '3000px';
    view.append(filler);
  });

  await overView(page);
  await page.mouse.wheel(0, 800);

  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  expect((await panel(page).boundingBox())!.y).toBe(top);
});

test('in a short window, the panel stays at the window top while it slides out after a scroll', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 470 });

  const id = await todo(page, { title: 'Budget feature' });

  await openTodo(page, id, 'Budget feature');

  await page.locator('.collection-view__view').evaluate((view) => {
    const filler = document.createElement('div');

    filler.style.height = '3000px';
    view.append(filler);
  });

  await overView(page);
  await page.mouse.wheel(0, 800);
  await expect.poll(async () => (await panel(page).boundingBox())!.y).toBeLessThanOrEqual(1);

  const during = await page.evaluate(
    () =>
      new Promise<{ phase?: string; top: number }>((resolve) => {
        const aside = document.querySelector<HTMLElement>('.fb-record-panel')!;

        const read = () => ({
          phase: aside.dataset.phase,
          top: aside.isConnected ? aside.getBoundingClientRect().top : -1,
        });

        const observer = new MutationObserver(() => {
          if (aside.dataset.phase !== 'closing') return;
          observer.disconnect();
          resolve(read());
        });

        observer.observe(aside, { attributeFilter: ['data-phase'] });

        window.setTimeout(() => {
          observer.disconnect();
          resolve(read());
        }, 2000);

        aside.focus();
        aside.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
      }),
  );

  expect(during.phase).toBe('closing');
  expect(during.top).toBeLessThanOrEqual(1);
});
