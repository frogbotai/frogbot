const nested = /:([\w-]+)\(([^()]*)\)/;

/**
 * Lines of the CSS rules that put `:has()` before the element they style and name that element only
 * by `*`, `:not()` or another pseudo-class, such as `.row:has(.open) > :not(.cell)`. The browser
 * pools what every such rule can restyle, so one of them makes each element added under any `:has()`
 * match restyle everything there. Reads nested rules too.
 */
export function wideHasRules(source) {
  const css = source.replace(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, (text) =>
    text.replace(/[^\n]/g, ' '),
  );

  const lines = [];
  const parents = [];
  let start = 0;

  for (const { 0: mark, index } of css.matchAll(/[{};]/g)) {
    const prelude = css.slice(start, index);

    if (mark === '}') parents.pop();
    else if (mark === '{' && prelude.trim().startsWith('@')) parents.push(parents.at(-1));
    else if (mark === '{') {
      const rule = readSelectors(prelude, parents.at(-1));

      if (rule.wide) lines.push(css.slice(0, start + prelude.search(/\S/)).split('\n').length);

      parents.push(asCompound(rule.selectors));
    }

    start = index + 1;
  }

  return lines;
}

function readSelectors(text, parent) {
  let flat = text.replace(/\[[^\]]*\]/g, '[]');
  let wide = false;

  while (nested.test(flat)) {
    flat = flat.replace(nested, (_, pseudo, inner) => {
      const name = pseudo.toLowerCase();

      if (name !== 'is' && name !== 'where') {
        return name === 'has' || inner.includes(':has') ? ':has' : `:${name}`;
      }

      const branches = inner.split(',');

      wide ||= branches.some(isWide);

      return asCompound(branches);
    });
  }

  const selectors = flat
    .split(',')
    .map((selector) =>
      parent === undefined || selector.includes('&')
        ? selector.replaceAll('&', parent ?? '')
        : `${parent} ${selector}`,
    );

  return { selectors, wide: wide || selectors.some(isWide) };
}

const compounds = (selector) => selector.trim().split(/[\s>+~]+/);

const isNamed = (selector) => /^[a-z]|[.#[]/i.test(compounds(selector).at(-1));

const isWide = (selector) =>
  !isNamed(selector) &&
  compounds(selector)
    .slice(0, -1)
    .some((compound) => compound.includes(':has'));

const asCompound = (selectors) =>
  `${selectors.some((selector) => selector.includes(':has')) ? ':has' : ''}${selectors.every(isNamed) ? '[]' : ':is'}`;
