import { expect, type Page, test } from '@playwright/test';

const help = {
  'Due Date': 'The day the client expects it. Leave empty when there is no deadline.',
  Estimate: 'Hours you expect it to take, such as 1:30.',
  Priority: 'How soon this needs doing compared with the rest of the project.',
};

async function openTaskPanel(page: Page) {
  const response = await page.request.get('/api/tasks?limit=1&depth=0&sort=id');
  const { docs } = (await response.json()) as { docs: Array<{ id: number }> };

  await page.goto(`/collections/tasks?record=${docs[0].id}`);
  await expect(page.locator('.fb-record-panel-properties')).toBeVisible({ timeout: 20_000 });

  return page.locator('.fb-record-panel');
}

async function openNewTask(page: Page) {
  await page.goto('/collections/tasks/create');
  await expect(page.locator('#field-title')).toBeVisible();
}

test.describe('field description as a tooltip', () => {
  test('moves the description behind a button after the label on the edit page', async ({
    page,
  }) => {
    await openNewTask(page);

    for (const [label, text] of Object.entries(help)) {
      await expect(page.getByRole('button', { name: `About ${label}` })).toBeVisible();
      await expect(page.getByText(text, { exact: true })).toHaveCount(0);
    }

    await expect(page.locator('.field-type.title .fb-field-description-label')).toHaveCount(0);
  });

  test('labels still point at their inputs', async ({ page }) => {
    await openNewTask(page);

    const labels = page.locator('.fb-field-description-label > label.field-label');

    await expect(labels).toHaveCount(Object.keys(help).length);

    for (const htmlFor of await labels.evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('for')),
    )) {
      expect(htmlFor).toBeTruthy();
      await expect(page.locator(`[id="${htmlFor}"]`)).toHaveCount(1);
    }
  });

  test('opens on hover and keyboard focus and closes on Escape', async ({ page }) => {
    await openNewTask(page);

    const button = page.getByRole('button', { name: 'About Priority' });

    await button.hover();
    await expect(page.getByRole('tooltip')).toHaveText(help.Priority);

    await page.mouse.move(0, 0);
    await expect(page.getByRole('tooltip')).toHaveCount(0);

    await button.focus();
    await expect(page.getByRole('tooltip')).toHaveText(help.Priority);
    await expect(button).toHaveAttribute(
      'aria-describedby',
      (await page.getByRole('tooltip').getAttribute('id')) ?? '',
    );

    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toHaveCount(0);
  });

  test('list column headers show no button', async ({ page }) => {
    await page.goto('/collections/tasks');
    await expect(page.locator('thead').first()).toContainText('Priority');
    await expect(page.locator('thead .fb-field-description-label__button')).toHaveCount(0);
  });
});

test.describe('field description as a tooltip in the record panel', () => {
  test('puts the button in the label column of every opted-in row', async ({ page }) => {
    const panel = await openTaskPanel(page);

    for (const [label, text] of Object.entries(help)) {
      const row = panel.locator('.fb-record-panel-properties__row', {
        has: page.getByRole('button', { name: `About ${label}` }),
      });

      const button = row.getByRole('button', { name: `About ${label}` });
      const name = row.locator('.fb-field-description-label > .field-label');

      await expect(button).toBeVisible();
      await expect(name).toHaveText(label);
      await expect(row.getByText(text, { exact: true })).toHaveCount(0);

      const [labelBox, buttonBox, valueBox] = await Promise.all([
        name.boundingBox(),
        button.boundingBox(),
        row.locator('.field-type > :not(.field-label, label)').first().boundingBox(),
      ]);

      expect(buttonBox!.x).toBeGreaterThan(labelBox!.x);
      expect(buttonBox!.x + buttonBox!.width).toBeLessThanOrEqual(valueBox!.x);
      expect(
        Math.abs(buttonBox!.y + buttonBox!.height / 2 - (labelBox!.y + labelBox!.height / 2)),
      ).toBeLessThan(4);

      const htmlFor = await name.getAttribute('for');

      await expect(row.locator(`[id="${htmlFor}"]`)).toHaveCount(1);
    }

    await panel.getByRole('button', { name: 'About Priority' }).hover();
    await expect(page.getByRole('tooltip')).toHaveText(help.Priority);
  });
});

test.describe('field description as a tooltip on a phone', () => {
  test.use({ hasTouch: true, viewport: { height: 844, width: 390 } });

  test('a tap opens it and a tap elsewhere closes it', async ({ page }) => {
    await openNewTask(page);

    const button = page.getByRole('button', { name: 'About Estimate' });

    await button.scrollIntoViewIfNeeded();
    await button.tap();
    await expect(page.getByRole('tooltip')).toHaveText(help.Estimate);

    await page.locator('#field-title').tap();
    await expect(page.getByRole('tooltip')).toHaveCount(0);
  });
});
