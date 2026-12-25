/** Only a single color token can enter the Drive tile's CSS custom property. */
export function isSlideColor(value: string): boolean {
  if (value.length > 80) return false;

  return /^(?:#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})|(?:rgb|hsl)a?\([\d.% ,/+-]+\)|[a-z]+)$/i.test(
    value,
  );
}

function sectionStyles(section: string, css: string) {
  const id = /\sid\s*=\s*["']([^"']+)["']/i.exec(section)?.[1];
  const classes = /\sclass\s*=\s*["']([^"']+)["']/i.exec(section)?.[1]?.split(/\s+/) ?? [];
  const selectors = new Map([
    [':root', 0],
    ['section', 1],
  ]);

  for (const name of classes) {
    selectors.set('.' + name, 2);
    selectors.set('section.' + name, 3);
  }

  if (id) {
    selectors.set('#' + id, 4);
    selectors.set('section#' + id, 5);
  }

  const rules: { rank: number; style: string }[] = [];

  for (const rule of css.split('}')) {
    const [targets, style] = rule.split('{');

    if (!style || !targets) continue;

    const rank = targets
      .split(',')
      .reduce((highest, target) => Math.max(highest, selectors.get(target.trim()) ?? -1), -1);

    if (rank >= 0) rules.push({ rank, style });
  }

  const styles = rules.sort((a, b) => a.rank - b.rank).map(({ style }) => style);

  styles.push(/\sstyle\s*=\s*["']([^"']+)["']/i.exec(section)?.[1] ?? '');

  return styles;
}

/** Reads a cover's section declarations without evaluating deck CSS or returning it to Drive. */
export function slideBackground(html: string, css: string): string | undefined {
  const section = /<section\b[^>]*>/i.exec(html)?.[0];

  if (!section) return undefined;

  const variables = new Map<string, string>();
  let background = '';

  for (const style of sectionStyles(section, css)) {
    for (const declaration of style.split(';')) {
      const split = declaration.indexOf(':');

      if (split < 0) continue;
      const name = declaration.slice(0, split).trim();
      const value = declaration.slice(split + 1).trim();

      if (name.startsWith('--')) variables.set(name, value);
      if (/^background(?:-color|-image)?$/i.test(name)) background = value;
    }
  }

  const property = /^var\(\s*(--[\w-]+)\s*\)$/.exec(background)?.[1];

  if (property) background = variables.get(property) ?? '';
  if (!background || background.length > 1024) return undefined;

  const color = background.replace(
    /var\(\s*(--[\w-]+)\s*(?:,\s*([^()]+))?\)/g,
    (_, name: string, fallback?: string) => {
      const value = variables.get(name) ?? fallback?.trim();

      return value && isSlideColor(value) ? value : '';
    },
  );

  if (isSlideColor(color)) return color;
  if (
    !/^(?:repeating-)?(?:linear|radial|conic)-gradient\(/i.test(color) ||
    /url\s*\(/i.test(color)
  ) {
    return undefined;
  }

  return color.match(/#[\da-f]{3,8}\b|(?:rgb|hsl)a?\([\d.% ,/+-]+\)/gi)?.find(isSlideColor);
}
