import { expect, type Locator, test } from '@playwright/test';

import {
  type AdminTheme,
  optionPillTokens,
  readAdminColor,
  setAdminTheme,
} from './__helpers/adminTheme';
import { colorDifference, contrast, shownBackground } from './__helpers/color';
import { labelOptions, tasksSlug } from './fixtures/question/shared';

const labels = labelOptions.map(({ value }) => value);

const shipped = {
  title: 'Shipped',
  status: 'done',
  labels,
  dueAt: '2026-01-15T12:00:00.000Z',
  endsAt: '2026-01-15T15:00:00.000Z',
};

const queued = { title: 'Queued', status: 'backlog' };

const loose = { title: 'Loose' };

const columns = encodeURIComponent(JSON.stringify(['status', 'labels', 'title']));

const listPath = `/collections/${tasksSlug}?columns=${columns}`;

let shippedId: number | string;

async function expectPills(scope: Locator) {
  const pills = scope.locator('.fb-option-pill');

  await expect(pills).toHaveText(labelOptions.map(({ label }) => label));

  for (const [index, { color }] of labelOptions.entries()) {
    await expect(pills.nth(index)).toHaveClass(
      new RegExp(`(^|\\s)fb-option-pill--${color}(\\s|$)`),
    );
  }
}

function readPillColors(scope: Locator) {
  return scope.locator('.fb-option-pill').evaluateAll((pills) =>
    pills.map((pill) => ({
      text: getComputedStyle(pill).color,
      background: getComputedStyle(pill).backgroundColor,
    })),
  );
}

test.beforeEach(async ({ page }) => {
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);

  for (const data of [shipped, queued, loose]) {
    const response = await page.request.post(`/api/${tasksSlug}`, { data });

    expect(response.ok()).toBe(true);

    if (data === shipped) shippedId = (await response.json()).doc.id;
  }
});

test.afterEach(async ({ page }) => {
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
});

test('the List link around a coloured status keeps its classes, and the title opens the record', async ({
  page,
}) => {
  await page.goto(listPath);

  const link = page
    .getByRole('row')
    .filter({ hasText: /Shipped/ })
    .locator('td.cell-status a');

  await expect(link).toHaveClass(/(^|\s)selected--done(\s|$)/);
  await expect(link.locator('.fb-option-pill--green')).toHaveText('Done');
  expect(await link.getAttribute('href')).toMatch(
    new RegExp(`/collections/${tasksSlug}/${shippedId}$`),
  );

  await page
    .getByRole('row')
    .filter({ hasText: /Shipped/ })
    .locator('td.cell-title')
    .click();

  await expect(page).toHaveURL(new RegExp(`[?&]record=${shippedId}(&|$)`));
  await expect(page.locator('.fb-record-panel #field-title')).toHaveValue('Shipped');
});

test('the List shows a pill per stored value and gray for an uncoloured option', async ({
  page,
}) => {
  await page.goto(listPath);

  await expectPills(
    page
      .getByRole('row')
      .filter({ hasText: /Shipped/ })
      .locator('td.cell-labels'),
  );

  const queuedStatus = page
    .getByRole('row')
    .filter({ hasText: /Queued/ })
    .locator('td.cell-status .fb-option-pill');

  await expect(queuedStatus).toHaveText('Backlog');
  await expect(queuedStatus).toHaveClass(/(^|\s)fb-option-pill--gray(\s|$)/);
});

test('Board column headers and cards show the option colours', async ({ page }) => {
  await page.goto(`/collections/${tasksSlug}/board`);

  const header = (label: string) => page.locator('.frog-board__column-header', { hasText: label });

  await expect(header('Done').locator('.fb-option-pill--green')).toHaveText('Done');
  await expect(header('Done').locator('.frog-board__column-count')).toHaveText('1');
  await expect(header('Backlog').locator('.fb-option-pill--gray')).toHaveText('Backlog');
  await expect(header('Uncategorized').locator('.frog-board__column-label--none')).toHaveText(
    'Uncategorized',
  );
  await expect(header('Uncategorized').locator('.fb-option-pill')).toHaveCount(0);

  const card = page.locator('.frog-board__card', { hasText: shipped.title });

  await expectPills(card.locator('.fb-card__fact', { hasText: labelOptions[0].label }));
});

test('a Calendar event shows the coloured status', async ({ page }) => {
  await page.goto(`/collections/${tasksSlug}/calendar?mode=day&date=2026-01-15T00:00:00.000Z`);

  const event = page.locator('.frog-calendar__event', { hasText: shipped.title });

  await expect(event.locator('.fb-option-pill--green')).toHaveText('Done');
});

for (const theme of ['light', 'dark'] satisfies AdminTheme[]) {
  test(`every pill is readable, on its Payload token, and distinct in the ${theme} theme`, async ({
    page,
  }, testInfo) => {
    await setAdminTheme(page, theme);
    await page.goto(listPath);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

    const labelsCell = page
      .getByRole('row')
      .filter({ hasText: /Shipped/ })
      .locator('td.cell-labels');

    await expectPills(labelsCell);

    const pills = await readPillColors(labelsCell);

    for (const [index, pill] of pills.entries()) {
      const tokens = optionPillTokens[labels[index]];

      const shown = await shownBackground(labelsCell.locator('.fb-option-pill').nth(index));

      expect(
        contrast({ text: pill.text, background: shown }),
        `${labels[index]} contrast in ${theme}`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(pill.background, `${labels[index]} background in ${theme}`).toBe(
        await readAdminColor(page, tokens.background),
      );
      expect(pill.text, `${labels[index]} text in ${theme}`).toBe(
        await readAdminColor(page, tokens.text),
      );
    }

    await expect(
      labelsCell.locator('.fb-option-pill--gray'),
      `gray keeps its hairline ring in ${theme}`,
    ).toHaveCSS(
      'box-shadow',
      `${await readAdminColor(page, '--color-border')} 0px 0px 0px 1px inset`,
    );

    const byColor = Object.fromEntries(labels.map((color, index) => [color, pills[index]]));

    for (const [index, a] of labels.entries()) {
      for (const b of labels.slice(index + 1)) {
        expect(
          Math.max(
            colorDifference(byColor[a].background, byColor[b].background),
            colorDifference(byColor[a].text, byColor[b].text),
          ),
          `${a}/${b} difference in ${theme}`,
        ).toBeGreaterThanOrEqual(6);
      }
    }

    await labelsCell.screenshot({ path: testInfo.outputPath(`option-pills-${theme}.png`) });
  });
}

test('the API returns the stored values with no colour', async ({ page }) => {
  const response = await page.request.get(`/api/${tasksSlug}/${shippedId}`);

  expect(response.ok()).toBe(true);

  const document = await response.json();

  expect(document.status).toBe('done');
  expect(document.labels).toStrictEqual(labels);
  expect(JSON.stringify(document)).not.toContain('color');
});
