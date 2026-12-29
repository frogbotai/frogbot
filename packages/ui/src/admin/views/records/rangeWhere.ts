/**
 * The `where` that loads records overlapping a range: a start on or before its end, and an end on
 * or after its start, or no end and a start inside it. With an `end` field it also loads records
 * with no start whose end falls inside the range, in a flat `or` that stays within the REST query's
 * nesting depth.
 */
export function getRangeWhere({
  end,
  range,
  start,
}: {
  end?: string;
  range: { end: string; start: string };
  start: string;
}): Record<string, unknown> {
  if (!end) {
    return {
      and: [
        { [start]: { less_than_equal: range.end } },
        { [start]: { greater_than_equal: range.start } },
      ],
    };
  }

  return {
    or: [
      {
        and: [
          { [start]: { less_than_equal: range.end } },
          { [end]: { greater_than_equal: range.start } },
        ],
      },
      {
        and: [
          { [end]: { exists: false } },
          { [start]: { greater_than_equal: range.start } },
          { [start]: { less_than_equal: range.end } },
        ],
      },
      {
        and: [
          { [start]: { exists: false } },
          { [end]: { greater_than_equal: range.start } },
          { [end]: { less_than_equal: range.end } },
        ],
      },
    ],
  };
}
