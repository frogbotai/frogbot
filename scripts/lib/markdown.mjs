/** The source with fenced code blanked, and inline code too unless `inline` is false. Line numbers are kept. */
export function withoutCode(source, { inline = true } = {}) {
  let fence;

  return source
    .split('\n')
    .map((line) => {
      const marker = line.match(/^ {0,3}(`{3,}|~{3,})/);

      if (marker) {
        if (!fence) fence = marker[1];
        else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = undefined;

        return '';
      }

      if (fence) return '';
      if (!inline) return line;

      return line.replace(/`[^`\n]*`/g, (match) => ' '.repeat(match.length));
    })
    .join('\n');
}

/** A heading's anchor, as the docs site builds it. */
export function headingSlug(heading) {
  return heading
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .replace(/ /g, '-');
}

/** Each heading outside code, by its anchor: a repeated heading gets `-1`, `-2`… as on the docs site. */
export function headingAnchors(source) {
  const counts = new Map();
  const anchors = new Map();

  for (const line of withoutCode(source, { inline: false }).split('\n')) {
    const heading = /^ {0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/.exec(line);

    if (!heading) continue;

    const base = headingSlug(heading[1]);
    const count = counts.get(base) ?? 0;

    counts.set(base, count + 1);
    anchors.set(count === 0 ? base : `${base}-${count}`, heading[1]);
  }

  return anchors;
}

/** A docs page's title, or `undefined` when it has none. */
export function frontmatterTitle(source) {
  return source.match(/^---\n[\s\S]*?^title:\s*(.+?)\s*$/m)?.[1].replace(/^(['"])(.*)\1$/, '$2');
}

/** The fenced code blocks, each `line` its first line of code, and the lines outside them. */
export function docsFences(content) {
  const fences = [];
  const outside = [];
  let open;

  content.split('\n').forEach((line, index) => {
    const match = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);

    if (open) {
      if (
        match &&
        match[1][0] === open.char &&
        match[1].length >= open.length &&
        !match[2].trim()
      ) {
        fences.push(open);
        open = undefined;
      } else {
        open.content += `${line}\n`;
      }

      return;
    }

    if (match) {
      open = {
        char: match[1][0],
        length: match[1].length,
        language: match[2].trim().split(/\s+/, 1)[0],
        line: index + 2,
        content: '',
      };
    } else {
      outside.push({ line: index + 1, content: line });
    }
  });

  if (open) fences.push(open);

  return { fences, outside };
}
