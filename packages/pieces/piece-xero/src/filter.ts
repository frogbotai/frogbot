/** `Name=="Acme"`, as Xero's `where` parameter writes it. */
export const equals = (field: string, value: string) =>
  `${field}=="${value.replaceAll('"', '\\"')}"`;

/** One value alone, several joined with OR in brackets, none as undefined. */
export function anyOf(field: string, values: string[]) {
  const terms = values.map((value) => equals(field, value));

  return terms.length > 1 ? `(${terms.join(' OR ')})` : terms[0];
}
