import { readFileSync } from 'node:fs';

import { type Browser, expect, test } from '@playwright/test';

import { userInitials } from '../../packages/ui/src/components/user-avatar';

const source = (file: string) => new URL(`../../packages/ui/src/${file}`, import.meta.url);

const inter = `data:font/woff2;base64,${readFileSync(source('fonts/inter-latin.woff2')).toString('base64')}`;

const css = ['layers.css', 'theme.css', 'base.css', 'components/avatar.css']
  .concat('components/user-avatar.css')
  .map((file) => readFileSync(source(file), 'utf8'))
  .concat(readFileSync(source('fonts.css'), 'utf8').replace('./fonts/inter-latin.woff2', inter))
  .join('\n');

const avatars = [
  { name: 'Rae', size: 16 },
  { name: 'Ada Lovelace', size: 20 },
  { name: 'Colby', size: 24 },
  { name: 'Colby Gilbert', size: 24 },
  { name: 'Colby Gilbert', size: 32 },
  { name: 'Ana', size: 40 },
];

const cell = 60;

const steps = [0, 0.2, 0.4, 0.6, 0.8];

const avatar = (name: string, size: number) =>
  `<span class="fb-avatar fb-user-avatar" style="font-size:${Math.max(9, Math.round(size * 0.42))}px;height:${size}px;width:${size}px"><span class="fb-avatar__fallback"><svg class="fb-user-avatar__initials"><text x="50%" y="50%">${userInitials(name)}</text></svg></span></span>`;

const markup = steps
  .flatMap((step, row) =>
    avatars.map(
      ({ name, size }, column) =>
        `<div data-case="${size}px ${name}" data-size="${size}" style="position:absolute;left:${column * cell + step}px;top:${row * cell + step}px;width:${cell}px;height:${cell}px;padding:8px;box-sizing:border-box">${avatar(name, size)}</div>`,
    ),
  )
  .join('');

async function offsets(browser: Browser, deviceScaleFactor: number) {
  const context = await browser.newContext({
    deviceScaleFactor,
    viewport: { width: avatars.length * cell + 20, height: steps.length * cell + 20 },
  });

  const page = await context.newPage();

  await page.setContent(
    `<!doctype html><body style="margin:0;background:#fff;font-family:var(--font-body)">${markup}</body>`,
  );

  await page.addStyleTag({ content: css });

  await page.addStyleTag({
    content:
      '.fb-avatar, .fb-avatar__fallback { border-radius: 0 !important; } .fb-avatar__fallback { background: #f00 !important; color: #000 !important; }',
  });

  await page.evaluate(() => document.fonts.load('600 10px Inter'));

  const png = (await page.screenshot({ scale: 'device' })).toString('base64');

  const measured = await page.evaluate(
    async ({ png, scale }) => {
      const bitmap = await createImageBitmap(
        await (await fetch(`data:image/png;base64,${png}`)).blob(),
      );

      const canvas = document.createElement('canvas');

      canvas.width = bitmap.width;
      canvas.height = bitmap.height;

      const context = canvas.getContext('2d')!;

      context.drawImage(bitmap, 0, 0);

      return [...document.querySelectorAll<HTMLElement>('[data-case]')].map((wrapper) => {
        const box = wrapper.getBoundingClientRect();
        const left = Math.ceil(box.left * scale);
        const top = Math.ceil(box.top * scale);
        const width = Math.floor(box.width * scale) - 1;
        const height = Math.floor(box.height * scale) - 1;
        const { data } = context.getImageData(left, top, width, height);

        const edges = (channel: number) => {
          let first: number | undefined;
          let last = 0;

          for (let y = 0; y < height; y++) {
            let cover = 0;

            for (let x = 0; x < width; x++) {
              cover = Math.max(cover, (255 - data[(y * width + x) * 4 + channel]) / 255);
            }

            if (cover > 0.03) {
              first ??= y + 1 - cover;
              last = y + cover;
            }
          }

          return ((first ?? 0) + last) / 2;
        };

        return {
          name: wrapper.dataset.case!,
          offset: (edges(0) - edges(1)) / scale,
          size: Number(wrapper.dataset.size),
        };
      });
    },
    { png, scale: deviceScaleFactor },
  );

  await context.close();

  return measured;
}

const zooms = [1, 1.1, 1.25, 1.3, 1.5];

const sidebar = 24;

const limit = (size: number, deviceScaleFactor: number) =>
  size === sidebar ? 0.5 : Math.max(0.5, 1 / deviceScaleFactor);

for (const display of [1, 2]) {
  test(`sidebar initials sit within 0.5px of the circle's centre, other sizes within 0.5px or a device pixel, at every zoom on a ${display}x display`, async ({
    browser,
  }) => {
    const off: string[] = [];

    for (const zoom of zooms) {
      off.push(
        ...(await offsets(browser, zoom * display))
          .filter(({ offset, size }) => Math.abs(offset) > limit(size, zoom * display))
          .map(({ name, offset }) => `${Math.round(zoom * 100)}% ${name}: ${offset.toFixed(2)}px`),
      );
    }

    expect(off).toEqual([]);
  });
}
