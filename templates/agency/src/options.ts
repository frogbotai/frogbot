import type { OptionObject } from 'frogbot';

/** How a project is going; projects and their weekly updates share it. */
export const healthOptions = [
  { label: 'On track', value: 'on-track', color: 'green' },
  { label: 'At risk', value: 'at-risk', color: 'yellow' },
  { label: 'Off track', value: 'off-track', color: 'red' },
] satisfies OptionObject[];

/** A calendar date with no time, shown the way every other date in the app is. */
export const dayOnly = { date: { pickerAppearance: 'dayOnly' as const } };

/** A date and a time of day, for meetings. */
export const dayAndTime = { date: { pickerAppearance: 'dayAndTime' as const } };
