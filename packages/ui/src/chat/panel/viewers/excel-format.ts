const BUILT_IN_FORMATS: Record<number, string> = {
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  5: '"$"#,##0_);("$"#,##0)',
  6: '"$"#,##0_);[Red]("$"#,##0)',
  7: '"$"#,##0.00_);("$"#,##0.00)',
  8: '"$"#,##0.00_);[Red]("$"#,##0.00)',
  9: '0%',
  10: '0.00%',
  37: '#,##0_);(#,##0)',
  38: '#,##0_);[Red](#,##0)',
  39: '#,##0.00_);(#,##0.00)',
  40: '#,##0.00_);[Red](#,##0.00)',
};

const NUM_FMT = /<numFmt\b([^>]*)\/?>/g;
const CELL_XFS = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/;
const XF = /<xf\b([^>]*?)\/?>/g;
const CELL_START = /<c\b([^>]*?)\/?>/g;

function attribute(attributes: string, name: string): string | undefined {
  return new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes)?.[1];
}

function decodeXml(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Each cell style's number format code, by style index, from `xl/styles.xml`. */
export function readNumberFormats(styles: string | undefined): (string | undefined)[] {
  if (!styles) return [];

  const custom = new Map<number, string>();

  for (const [, attributes] of styles.matchAll(NUM_FMT)) {
    const id = Number(attribute(attributes, 'numFmtId'));
    const code = attribute(attributes, 'formatCode');

    if (Number.isInteger(id) && code !== undefined) custom.set(id, decodeXml(code));
  }

  const xfs = CELL_XFS.exec(styles)?.[1] ?? '';

  return Array.from(xfs.matchAll(XF), ([, attributes]) => {
    const id = Number(attribute(attributes, 'numFmtId') ?? 0);

    return custom.get(id) ?? BUILT_IN_FORMATS[id];
  });
}

/** Each styled cell's style index in a worksheet, keyed `row:column`, both counted from 1. */
export function readCellStyles(sheet: string): Map<string, number> {
  const styles = new Map<string, number>();

  for (const [, attributes] of sheet.matchAll(CELL_START)) {
    const reference = /^([A-Z]{1,3})(\d+)$/.exec(attribute(attributes, 'r') ?? '');
    const style = Number(attribute(attributes, 's'));

    if (!reference || !Number.isInteger(style) || style <= 0) continue;

    let column = 0;

    for (const letter of reference[1]) column = column * 26 + letter.charCodeAt(0) - 64;

    styles.set(`${reference[2]}:${column}`, style);
  }

  return styles;
}

type Section = {
  prefix: string;
  suffix: string;
  decimals: number;
  grouped: boolean;
  percent: boolean;
  scale: number;
};

function sections(code: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quoted = false;

  for (let index = 0; index < code.length; index += 1) {
    const char = code[index];

    if (char === '\\' && !quoted) {
      current += char + (code[index + 1] ?? '');
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
      current += char;
    } else if (char === ';' && !quoted) {
      parts.push(current);
      current = '';
    } else {
      current += char;
    }
  }

  parts.push(current);

  return parts;
}

function parseSection(section: string): Section | undefined {
  let prefix = '';
  let suffix = '';
  let digits = '';
  let percent = false;
  let started = false;
  let ended = false;

  const literal = (text: string) => {
    if (started) {
      ended = true;
      suffix += text;
    } else {
      prefix += text;
    }
  };

  for (let index = 0; index < section.length; index += 1) {
    const char = section[index];

    if (char === '"') {
      const end = section.indexOf('"', index + 1);

      if (end === -1) return undefined;

      literal(section.slice(index + 1, end));
      index = end;
    } else if (char === '\\') {
      literal(section[index + 1] ?? '');
      index += 1;
    } else if (char === '[') {
      const end = section.indexOf(']', index);

      if (end === -1) return undefined;

      const inner = section.slice(index + 1, end);

      if (inner.startsWith('$')) literal(inner.slice(1).split('-', 1)[0]);
      else if (/^[<>=]/.test(inner)) return undefined;

      index = end;
    } else if (char === '_' || char === '*') {
      index += 1;
    } else if ('0#?.,'.includes(char) && !ended) {
      started = true;
      digits += char;
    } else if (char === ',' && ended) {
      digits += char;
    } else if (char === '%') {
      percent = true;
      literal('%');
    } else if (/[eE@/]/.test(char) || /[dmyhs]/i.test(char)) {
      return undefined;
    } else {
      literal(char);
    }
  }

  if (!started || digits.includes('?')) return undefined;

  const trailing = /,+$/.exec(digits)?.[0].length ?? 0;
  const body = digits.slice(0, digits.length - trailing);
  const point = body.indexOf('.');
  const decimals = point === -1 ? 0 : body.length - point - 1;

  return {
    prefix,
    suffix,
    decimals,
    grouped: body.includes(','),
    percent,
    scale: 1000 ** trailing,
  };
}

/**
 * A number shown with its cell's Excel format code: `"$"#,##0` gives `$1,250,000` and `0.0%`
 * gives `24.5%`, with the reader's digit grouping and decimal mark. Undefined when the format is
 * General or one this doesn't follow.
 */
export function formatNumber(value: number, code: string | undefined): string | undefined {
  if (!code || !Number.isFinite(value) || /^general$/i.test(code.trim())) return undefined;

  const parts = sections(code);
  const negative = value < 0 && parts.length > 1;
  const zero = value === 0 && parts.length > 2;
  const section = parseSection(parts[zero ? 2 : negative ? 1 : 0]);

  if (!section) return undefined;

  const shown = ((negative ? -value : value) * (section.percent ? 100 : 1)) / section.scale;
  const text = new Intl.NumberFormat(undefined, {
    maximumFractionDigits: section.decimals,
    minimumFractionDigits: section.decimals,
    useGrouping: section.grouped,
  }).format(Math.abs(shown));

  const sign = shown < 0 && !negative && Number(text.replace(/\D/g, '')) !== 0 ? '-' : '';

  return `${sign}${section.prefix}${text}${section.suffix}`.trim();
}
