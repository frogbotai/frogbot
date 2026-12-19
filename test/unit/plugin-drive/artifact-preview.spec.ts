import { describe, expect, it } from 'vitest';

import { extractArtifactPreview } from '../../../packages/plugins/plugin-drive/src/artifacts.js';

describe('Drive slide previews', () => {
  it('uses the chosen cover and the first resolved color stop without exposing speaker notes or CSS', () => {
    const preview = extractArtifactPreview('slides', {
      cover: 'pilot',
      css: ':root{--pine:#123B2D;--paper:#F4EFE3}section{background:var(--paper)}',
      slides: [
        { id: 'intro', html: '<section style="background:#fff"><h1>Introduction</h1></section>' },
        {
          id: 'pilot',
          html: '<section id="pilot" style="background:linear-gradient(135deg,var(--pine) 0%,#0F2F24 100%);"><h2>The second visit</h2></section><aside><h1>Private discussion</h1></aside>',
          notes: 'Private notes',
        },
      ],
    });

    expect(preview).toEqual({
      kind: 'slides',
      headline: 'The second visit',
      slideCount: 2,
      background: '#123B2D',
    });
  });

  it('falls back to the first slide and matches its section class without picking child styles', () => {
    const preview = extractArtifactPreview('slides', {
      cover: 'removed',
      css: ':root{--paper:#eee}.hero{background-color:var(--paper)}.hero h1{background:red}section{background:#fff}',
      slides: [{ id: 'first', html: '<section class="intro hero"><h1>Welcome</h1></section>' }],
    });

    expect(preview).toMatchObject({ headline: 'Welcome', background: '#eee' });
  });

  it.each([
    ['#0f172a', '#0f172a'],
    ['radial-gradient(circle, rgb(20, 55, 42), #eee)', 'rgb(20, 55, 42)'],
    ['linear-gradient(to right, var(--missing), #234)', '#234'],
    ['var(--hero)', '#123B2D'],
    ['url(https://example.com/a.svg)', undefined],
    ['var(--external)', undefined],
    ['var(--unknown)', undefined],
    ['image-set(url(cover.png) 1x)', undefined],
  ])('returns only a solid color for %s', (background, expected) => {
    const preview = extractArtifactPreview('slides', {
      css: ':root{--pine:#123B2D;--hero:linear-gradient(var(--pine),#eee);--external:url(https://example.com/fetch)}',
      slides: [{ html: `<section style="background:${background}"></section>` }],
    });

    expect(preview?.kind === 'slides' && preview.background).toBe(expected);
  });
});
