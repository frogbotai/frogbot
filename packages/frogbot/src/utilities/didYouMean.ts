function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);

  for (let row = 1; row <= a.length; row += 1) {
    const current = [row];

    for (let column = 1; column <= b.length; column += 1) {
      current[column] = Math.min(
        previous[column] + 1,
        current[column - 1] + 1,
        previous[column - 1] + (a[row - 1] === b[column - 1] ? 0 : 1),
      );
    }

    previous = current;
  }

  return previous[b.length];
}

/** " Did you mean "x"?" for the closest option at most two edits away, else nothing. */
export function didYouMean(value: string, options: readonly string[]): string {
  const best = options
    .map((option) => ({
      distance: editDistance(value.toLowerCase(), option.toLowerCase()),
      option,
    }))
    .filter(({ distance }) => distance <= 2)
    .sort((a, b) => a.distance - b.distance)[0];

  return best ? ` Did you mean "${best.option}"?` : '';
}
