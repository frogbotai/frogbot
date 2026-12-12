import { expect, type Locator, type Page, test } from '@playwright/test';

const edge = 24;
const divider = 16;

async function editPost(page: Page) {
  const response = await page.request.post('/api/posts', { data: { title: 'Dialog post' } });
  expect(response.ok()).toBe(true);
  const { doc } = (await response.json()) as { doc: { id: number | string } };

  await page.goto(`/collections/posts/${doc.id}`);
  await page.getByLabel('Title').fill('Dialog post edited');
}

async function openDocumentMenu(page: Page, item: string) {
  await page.getByRole('button', { name: 'More options: Document' }).click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

function measure(dialog: Locator) {
  return dialog.evaluate((node) => {
    const rect = (element: Element | null) => {
      if (!element) throw new Error('missing dialog part');

      return element.getBoundingClientRect();
    };

    const box = rect(node);
    const header = rect(node.querySelector('.dialog__header'));
    const footer = rect(node.querySelector('.dialog__footer'));
    const text = node.querySelector('.dialog__body > *');

    if (!text) throw new Error('missing dialog text');

    const textBox = text.getBoundingClientRect();
    const buttons = Array.from(node.querySelectorAll('.dialog__footer button'));

    return {
      width: box.width,
      leftGap: rect(buttons[0] ?? null).left - box.left,
      rightGap: box.right - rect(buttons.at(-1) ?? null).right,
      labelOffset: Math.max(
        ...buttons.map((button) => {
          const outer = button.getBoundingClientRect();
          const inner = (button.querySelector('.btn__content') ?? button).getBoundingClientRect();

          return Math.abs(inner.left + inner.width / 2 - (outer.left + outer.width / 2));
        }),
      ),
      textTop: textBox.top - header.bottom,
      textBottom: footer.top - textBox.bottom,
      textLeft: textBox.left - box.left,
      textRight: box.right - textBox.right,
      textLines: Math.round(textBox.height / Number.parseFloat(getComputedStyle(text).lineHeight)),
    };
  });
}

async function expectRoomy(dialog: Locator) {
  await expect(dialog).toBeVisible();
  const spacing = await measure(dialog);

  expect(spacing.leftGap).toBeGreaterThanOrEqual(edge - 1);
  expect(spacing.rightGap).toBeCloseTo(edge, 0);
  expect(spacing.labelOffset).toBeLessThanOrEqual(1);
  expect(spacing.textTop).toBeGreaterThanOrEqual(divider);
  expect(spacing.textBottom).toBeGreaterThanOrEqual(divider);
  expect(spacing.textLeft).toBeCloseTo(edge, 0);
  expect(spacing.textRight).toBeCloseTo(edge, 0);

  return spacing;
}

test.describe('Payload dialogs', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await editPost(page);
  });

  test('leave without saving keeps buttons at their own width on the right and fits its message on two lines', async ({
    page,
  }) => {
    await page.locator('a[href="/collections/posts"]').first().click();

    const dialog = page.locator('.dialog:visible', { hasText: 'Leave anyway' });
    const spacing = await expectRoomy(dialog);

    await expect(dialog).toContainText(
      'Your changes have not been saved. If you leave now, you will lose your changes.',
    );
    expect(spacing.width).toBe(360);
    expect(spacing.textLines).toBe(2);
  });

  test('delete confirmation has the same spacing', async ({ page }) => {
    await openDocumentMenu(page, 'Delete');

    await expectRoomy(page.locator('.dialog:visible', { hasText: 'Confirm' }));
  });

  test('duplicate confirmation has the same spacing', async ({ page }) => {
    await openDocumentMenu(page, 'Duplicate');

    await expectRoomy(
      page.locator('.dialog:visible', { hasText: 'Duplicate without saving changes' }),
    );
  });
});
