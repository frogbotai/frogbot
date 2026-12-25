import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { coreFileViewers } from '../../../../packages/ui/src/chat/panel/core-viewers';
import { FileView } from '../../../../packages/ui/src/chat/panel/file-view';
import { readOffice } from '../../../../packages/ui/src/chat/panel/viewers/office-read';
import type { SlideShape } from '../../../../packages/ui/src/chat/panel/viewers/pptx-model';
import { readDeck, readSlide } from '../../../../packages/ui/src/chat/panel/viewers/pptx-read';
import { autoNumber } from '../../../../packages/ui/src/chat/panel/viewers/pptx-text';

const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1,
  0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89, 0, 0, 0, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78,
  0x9c, 0x63, 0, 1, 0, 0, 5, 0, 1, 0x0d, 0x0a, 0x2d, 0xb4, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

function rels(items: [id: string, type: string, target: string][]) {
  return `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items
    .map(
      ([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`,
    )
    .join('')}</Relationships>`;
}

const xfrm = (x: number, y: number, cx: number, cy: number) =>
  `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`;

const placeholder = (type: string, idx?: string) =>
  `<p:nvSpPr><p:cNvPr id="2" name="${type}"/><p:cNvSpPr/><p:nvPr><p:ph type="${type}"${idx ? ` idx="${idx}"` : ''}/></p:nvPr></p:nvSpPr>`;

const plain = (name: string) =>
  `<p:nvSpPr><p:cNvPr id="3" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>`;

const run = (text: string, properties = '') =>
  `<a:r><a:rPr lang="en-US"${properties}</a:rPr><a:t>${text}</a:t></a:r>`;

const THEME = `<?xml version="1.0"?><a:theme ${NS} name="Test"><a:themeElements><a:clrScheme name="Test"><a:dk1><a:sysClr val="windowText" lastClr="111111"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F2937"/></a:dk2><a:lt2><a:srgbClr val="F3F4F6"/></a:lt2><a:accent1><a:srgbClr val="2563EB"/></a:accent1><a:accent2><a:srgbClr val="16A34A"/></a:accent2><a:accent3><a:srgbClr val="F59E0B"/></a:accent3><a:accent4><a:srgbClr val="DC2626"/></a:accent4><a:accent5><a:srgbClr val="7C3AED"/></a:accent5><a:accent6><a:srgbClr val="0891B2"/></a:accent6><a:hlink><a:srgbClr val="2563EB"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink></a:clrScheme><a:fontScheme name="Test"><a:majorFont><a:latin typeface="Georgia"/></a:majorFont><a:minorFont><a:latin typeface="Verdana"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`;

const MASTER = `<?xml version="1.0"?><p:sldMaster ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg2"/></a:solidFill></p:bgPr></p:bg><p:spTree><p:sp>${placeholder('title')}<p:spPr>${xfrm(457200, 205740, 8229600, 857250)}</p:spPr><p:txBody><a:bodyPr anchor="ctr"/><a:p/></p:txBody></p:sp><p:sp>${placeholder('body', '1')}<p:spPr>${xfrm(457200, 1200150, 8229600, 3394710)}</p:spPr><p:txBody><a:bodyPr/><a:p/></p:txBody></p:sp><p:sp>${plain('Brand bar')}<p:spPr>${xfrm(0, 5000000, 9144000, 143500)}<a:solidFill><a:schemeClr val="accent1"/></a:solidFill></p:spPr></p:sp></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:defRPr sz="4400"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr marL="342900" indent="-342900"><a:buChar char="•"/><a:defRPr sz="2800"/></a:lvl1pPr><a:lvl2pPr marL="742950" indent="-285750"><a:buChar char="–"/><a:defRPr sz="2400"/></a:lvl2pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;

const LAYOUT = `<?xml version="1.0"?><p:sldLayout ${NS}><p:cSld><p:spTree><p:sp>${placeholder('title')}<p:spPr>${xfrm(914400, 300000, 7315200, 900000)}</p:spPr></p:sp></p:spTree></p:cSld></p:sldLayout>`;

const TABLE = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="9" name="Table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="457200" y="3200400"/><a:ext cx="4572000" cy="740000"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"/><a:tblGrid><a:gridCol w="1524000"/><a:gridCol w="1524000"/><a:gridCol w="1524000"/></a:tblGrid><a:tr h="370000"><a:tc gridSpan="2"><a:txBody><a:bodyPr/><a:p>${run('Quarter', '>')}</a:p></a:txBody></a:tc><a:tc hMerge="1"><a:txBody><a:bodyPr/><a:p/></a:txBody></a:tc><a:tc><a:txBody><a:bodyPr/><a:p>${run('Revenue', '>')}</a:p></a:txBody></a:tc></a:tr><a:tr h="370000"><a:tc><a:txBody><a:bodyPr/><a:p>${run('Q1', '>')}</a:p></a:txBody></a:tc><a:tc><a:txBody><a:bodyPr/><a:p>${run('Jan–Mar', '>')}</a:p></a:txBody></a:tc><a:tc><a:txBody><a:bodyPr/><a:p>${run('$1.2M', '>')}</a:p></a:txBody><a:tcPr><a:solidFill><a:srgbClr val="FEF3C7"/></a:solidFill></a:tcPr></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;

const PICTURE = `<p:pic><p:nvPicPr><p:cNvPr id="7" name="Logo" descr="Company logo"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId5"/></p:blipFill><p:spPr>${xfrm(6858000, 3200400, 1828800, 914400)}</p:spPr></p:pic>`;

function slideOne() {
  return `<?xml version="1.0"?><p:sld ${NS}><p:cSld><p:spTree><p:sp>${placeholder('title')}<p:spPr/><p:txBody><a:bodyPr/><a:p>${run('Quarterly review', '>')}</a:p></p:txBody></p:sp><p:sp>${placeholder('body', '1')}<p:spPr/><p:txBody><a:bodyPr/><a:p>${run('Revenue up', '>')}</a:p><a:p><a:pPr lvl="1"/>${run('Enterprise led', '>')}</a:p></p:txBody></p:sp><p:sp>${plain('Callout')}<p:spPr>${xfrm(4572000, 2571750, 2286000, 1143000)}<a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom><a:solidFill><a:schemeClr val="accent2"><a:lumMod val="75000"/></a:schemeClr></a:solidFill></p:spPr><p:txBody><a:bodyPr anchor="b"/><a:p><a:pPr algn="ctr"/>${run('Big win', ' sz="2400" b="1" i="1" u="sng"><a:solidFill><a:schemeClr val="bg1"/></a:solidFill>')}</a:p></p:txBody></p:sp>${TABLE}${PICTURE}</p:spTree></p:cSld></p:sld>`;
}

function slideTwo() {
  return `<?xml version="1.0"?><p:sld ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="accent5"/></a:solidFill></p:bgPr></p:bg><p:spTree><p:sp>${plain('Loose text')}<p:spPr/><p:txBody><a:bodyPr/><a:p><a:pPr><a:buAutoNum type="arabicPeriod"/></a:pPr>${run('First step', '>')}</a:p><a:p><a:pPr><a:buAutoNum type="arabicPeriod"/></a:pPr>${run('Second step', '>')}</a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
}

const NOTES = `<?xml version="1.0"?><p:notes ${NS}><p:cSld><p:spTree><p:sp>${placeholder('sldImg')}<p:spPr/></p:sp><p:sp>${placeholder('body', '1')}<p:spPr/><p:txBody><a:bodyPr/><a:p>${run('Thank the team', '>')}</a:p><a:p>${run('Then show the table', '>')}</a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>`;

function deck({
  size = '<p:sldSz cx="9144000" cy="5143500"/>',
  slides = [slideOne(), slideTwo()],
  extraSlides = 0,
}: { size?: string; slides?: string[]; extraSlides?: number } = {}) {
  const all = [...slides, ...Array.from({ length: extraSlides }, () => slideTwo())];
  const files: Record<string, string | Uint8Array> = {
    'ppt/presentation.xml': `<?xml version="1.0"?><p:presentation ${NS}><p:sldIdLst>${all
      .map((_, index) => `<p:sldId id="${256 + index}" r:id="rId${index + 1}"/>`)
      .join('')}</p:sldIdLst>${size}</p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels(
      all.map((_, index) => [`rId${index + 1}`, 'slide', `slides/slide${index + 1}.xml`]),
    ),
    'ppt/theme/theme1.xml': THEME,
    'ppt/slideMasters/slideMaster1.xml': MASTER,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': rels([
      ['rId1', 'theme', '../theme/theme1.xml'],
    ]),
    'ppt/slideLayouts/slideLayout1.xml': LAYOUT,
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': rels([
      ['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml'],
    ]),
    'ppt/notesSlides/notesSlide1.xml': NOTES,
    'ppt/media/image1.png': PNG,
  };

  all.forEach((xml, index) => {
    files[`ppt/slides/slide${index + 1}.xml`] = xml;

    files[`ppt/slides/_rels/slide${index + 1}.xml.rels`] = rels([
      ['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'],
      ...(index === 0
        ? ([
            ['rId5', 'image', '../media/image1.png'],
            ['rId6', 'notesSlide', '../notesSlides/notesSlide1.xml'],
          ] as [string, string, string][])
        : []),
    ]);
  });

  return new Uint8Array(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([name, data]) => [
          name,
          typeof data === 'string' ? strToU8(data) : data,
        ]),
      ),
    ),
  );
}

async function parts(bytes: Uint8Array<ArrayBuffer>) {
  const result = await readOffice({ kind: 'powerpoint', buffer: bytes.slice().buffer });

  if (!('files' in result)) throw new Error('unread');

  return result;
}

function find<T extends SlideShape['type']>(shapes: SlideShape[], type: T, name: string) {
  return shapes.find((shape) => shape.type === type && shape.name === name) as Extract<
    SlideShape,
    { type: T }
  >;
}

function show(bytes: Uint8Array<ArrayBuffer>) {
  const blob = new Blob([bytes], { type: PPTX });

  return render(
    <FileView
      file={{ blob, mediaType: PPTX, name: 'review.pptx', url: 'blob:review' }}
      viewers={coreFileViewers}
    />,
  );
}

describe('reading a deck', () => {
  it('reads the slide size, defaulting to 16:9, and the slide order', async () => {
    const { files } = await parts(deck());
    const wide = readDeck(files, 100);

    expect(wide).toMatchObject({ width: 9_144_000, height: 5_143_500, total: 2 });
    expect(wide.paths).toEqual(['ppt/slides/slide1.xml', 'ppt/slides/slide2.xml']);

    const square = readDeck(
      (await parts(deck({ size: '<p:sldSz cx="9144000" cy="6858000"/>' }))).files,
      1,
    );

    expect(square).toMatchObject({ width: 9_144_000, height: 6_858_000, total: 2 });
    expect(square.paths).toHaveLength(1);
    expect(readDeck((await parts(deck({ size: '' }))).files, 1)).toMatchObject({
      width: 9_144_000,
      height: 5_143_500,
    });
  });

  it("places a placeholder where its layout puts it, and styles it from the master's text styles", async () => {
    const { files } = await parts(deck());
    const slide = readSlide(files, 'ppt/slides/slide1.xml');
    const title = find(slide.shapes, 'shape', 'title');

    expect(title.box).toEqual({ x: 914_400, y: 300_000, width: 7_315_200, height: 900_000 });
    expect(title.text?.anchor).toBe('middle');
    expect(title.text?.paragraphs[0].runs[0]).toMatchObject({
      text: 'Quarterly review',
      size: 44,
      color: '#1f2937',
      font: 'Georgia',
    });

    const body = find(slide.shapes, 'shape', 'body');

    expect(body.box).toEqual({ x: 457_200, y: 1_200_150, width: 8_229_600, height: 3_394_710 });
    expect(
      body.text?.paragraphs.map(({ bullet, level, runs }) => [bullet, level, runs[0].size]),
    ).toEqual([
      ['•', 0, 28],
      ['–', 1, 24],
    ]);
    expect(body.text?.paragraphs[0]).toMatchObject({ marginLeft: 342_900, indent: -342_900 });
  });

  it('resolves theme colors, color changes, run styles and alignment', async () => {
    const { files } = await parts(deck());
    const slide = readSlide(files, 'ppt/slides/slide1.xml');
    const callout = find(slide.shapes, 'shape', 'Callout');

    expect(callout).toMatchObject({
      box: { x: 4_572_000, y: 2_571_750, width: 2_286_000, height: 1_143_000 },
      geometry: 'roundRect',
      fill: { color: expect.stringMatching(/^#[0-9a-f]{6}$/) },
    });
    expect((callout.fill as { color: string }).color).not.toBe('#16a34a');
    expect(callout.text?.anchor).toBe('bottom');
    expect(callout.text?.paragraphs[0].align).toBe('center');
    expect(callout.text?.paragraphs[0].runs[0]).toMatchObject({
      text: 'Big win',
      size: 24,
      bold: true,
      italic: true,
      underline: true,
      color: '#ffffff',
    });
  });

  it('fills a shape from its style unless it says no fill, skips hidden shapes and reads fallbacks', async () => {
    const box = xfrm(0, 0, 914_400, 914_400);
    const styled = (name: string, fill = '') =>
      `<p:sp>${plain(name)}<p:spPr>${box}${fill}</p:spPr><p:style><a:lnRef idx="0"/><a:fillRef idx="1"><a:srgbClr val="16A34A"/></a:fillRef></p:style><p:txBody><a:bodyPr/><a:p>${run(name, '>')}</a:p></p:txBody></p:sp>`;

    const slide = `<?xml version="1.0"?><p:sld ${NS} xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><p:cSld><p:spTree>${[
      styled('Styled'),
      styled('Bare', '<a:noFill/>'),
      styled('Gone').replace('<p:cNvPr ', '<p:cNvPr hidden="1" '),
      `<mc:AlternateContent><mc:Choice Requires="p14">${styled('New')}</mc:Choice><mc:Fallback>${styled('Old')}</mc:Fallback></mc:AlternateContent>`,
    ].join('')}</p:spTree></p:cSld></p:sld>`;

    const { files } = await parts(deck({ slides: [slide] }));
    const { shapes } = readSlide(files, 'ppt/slides/slide1.xml');

    expect(find(shapes, 'shape', 'Styled').fill).toEqual({ color: '#16a34a' });
    expect(find(shapes, 'shape', 'Bare').fill).toBeUndefined();
    expect(shapes.map((shape) => shape.name).slice(-3)).toEqual(['Styled', 'Bare', 'Old']);
  });

  it("draws the master's own shapes and background under the slide's", async () => {
    const { files } = await parts(deck());
    const first = readSlide(files, 'ppt/slides/slide1.xml');
    const second = readSlide(files, 'ppt/slides/slide2.xml');

    expect(first.background).toEqual({ color: '#f3f4f6' });
    expect(second.background).toEqual({ color: '#7c3aed' });
    expect(first.shapes[0]).toMatchObject({ name: 'Brand bar', fill: { color: '#2563eb' } });
  });

  it('reads a table as rows and cells, with spans, merges, header and cell fills', async () => {
    const { files } = await parts(deck());
    const table = find(readSlide(files, 'ppt/slides/slide1.xml').shapes, 'table', 'Table');

    expect(table.table.columns).toEqual([1_524_000, 1_524_000, 1_524_000]);
    expect(table.table.rows).toHaveLength(2);
    expect(table.table.rows[0].header).toBe(true);
    expect(table.table.rows[0].cells.map((cell) => cell.colSpan)).toEqual([2, 1]);
    expect(table.table.rows[0].cells[0].fill).toBe('#2563eb');
    expect(table.table.rows[1].cells[2].fill).toBe('#fef3c7');
  });

  it('names pictures by their part and reads the speaker notes body', async () => {
    const { files, media } = await parts(deck());
    const slide = readSlide(files, 'ppt/slides/slide1.xml');

    expect(find(slide.shapes, 'picture', 'Logo')).toMatchObject({
      image: 'ppt/media/image1.png',
      alt: 'Company logo',
    });
    expect(slide.notes).toEqual(['Thank the team', 'Then show the table']);
    expect(Object.keys(files)).not.toContain('ppt/media/image1.png');
    expect(Object.keys(media)).toEqual(['ppt/media/image1.png']);
  });

  it('numbers auto-numbered paragraphs and lays out a shape with no position in reading order', async () => {
    const { files } = await parts(deck());
    const loose = find(readSlide(files, 'ppt/slides/slide2.xml').shapes, 'shape', 'Loose text');

    expect(loose.box).toBeUndefined();
    expect(loose.text?.paragraphs.map((paragraph) => paragraph.bullet)).toEqual(['1.', '2.']);
    expect(
      ['alphaLcParenR', 'romanUcPeriod', 'arabicParenBoth'].map((type) => autoNumber(type, 4)),
    ).toEqual(['d)', 'IV.', '(4)']);
  });
});

describe('the PowerPoint viewer', () => {
  const made: Blob[] = [];

  beforeEach(() => {
    made.length = 0;

    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      made.push(blob as Blob);

      return `blob:image-${made.length}`;
    });

    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  });

  afterEach(() => vi.restoreAllMocks());

  it('draws each shape at its share of the slide, with the table as a table', async () => {
    show(deck());

    const stage = await screen.findByRole('region', { name: 'Slide 1 of 2' });
    const callout = within(stage).getByText('Big win').closest('.fb-slide__shape') as HTMLElement;

    expect(callout.style.left).toBe('50%');
    expect(callout.style.top).toBe('50%');
    expect(callout.style.width).toBe('25%');
    expect(within(stage).getByRole('table')).toBeTruthy();
    expect(within(stage).getByRole('cell', { name: 'Quarter' }).getAttribute('colspan')).toBe('2');
    expect(
      (await within(stage).findByRole('img', { name: 'Company logo' })).getAttribute('src'),
    ).toMatch(/^blob:image-/);
    expect(made[0]?.type).toBe('image/png');
  });

  it('moves between slides with the buttons, the arrow keys and the thumbnails', async () => {
    const user = userEvent.setup();

    show(deck());

    const stage = await screen.findByRole('region', { name: 'Slide 1 of 2' });

    expect(screen.getByRole('button', { name: 'Previous slide' })).toHaveProperty('disabled', true);

    await user.click(screen.getByRole('button', { name: 'Next slide' }));

    expect(screen.getByText('Slide 2 / 2')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next slide' })).toHaveProperty('disabled', true);
    expect(screen.getByText('Second step')).toBeTruthy();

    fireEvent.keyDown(screen.getByRole('region', { name: 'Slide 2 of 2' }), { key: 'ArrowLeft' });

    expect(screen.getByRole('region', { name: 'Slide 1 of 2' })).toBeTruthy();

    fireEvent.keyDown(screen.getByRole('region', { name: 'Slide 1 of 2' }), { key: 'ArrowRight' });

    expect(screen.getByRole('region', { name: 'Slide 2 of 2' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Slide 1' }));

    expect(screen.getByRole('button', { name: 'Slide 1' }).getAttribute('aria-current')).toBe(
      'true',
    );
    expect(stage.isConnected).toBe(true);
  });

  it("shows a slide's speaker notes in a section that opens", async () => {
    const user = userEvent.setup();

    show(deck());

    const summary = await screen.findByText('Speaker notes');
    const details = summary.closest('details') as HTMLDetailsElement;

    expect(details.open).toBe(false);

    await user.click(summary);

    expect(details.open).toBe(true);
    expect(within(details).getByText('Thank the team')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Next slide' }));

    expect(screen.queryByText('Speaker notes')).toBeNull();
  });

  it('shows the first 100 slides with a notice and Download, and inflates no image it does not show', async () => {
    show(deck({ extraSlides: 101 }));

    expect(await screen.findByText('Showing the first 100 of 103 slides.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download' })).toBeTruthy();
    expect(screen.getByText('Slide 1 / 100')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Slide \d+$/ })).toHaveLength(100);
    expect(made.filter((blob) => blob.type === 'image/png')).toHaveLength(1);
  });
});
