/** Pondside's five teammates. They get random passwords nobody is told, so they can't sign in. */
export const TEAMMATES = [
  {
    key: 'maya',
    name: 'Maya Chen',
    email: 'maya@example.com',
    jobTitle: 'Design lead',
    role: 'manager',
  },
  {
    key: 'theo',
    name: 'Theo Okafor',
    email: 'theo@example.com',
    jobTitle: 'Engineer',
    role: 'member',
  },
  {
    key: 'priya',
    name: 'Priya Raman',
    email: 'priya@example.com',
    jobTitle: 'Project manager',
    role: 'manager',
  },
  {
    key: 'sam',
    name: 'Sam Alvarez',
    email: 'sam@example.com',
    jobTitle: 'Designer',
    role: 'member',
  },
  {
    key: 'jonas',
    name: 'Jonas Weber',
    email: 'jonas@example.com',
    jobTitle: 'Engineer',
    role: 'member',
  },
] as const;

/** A teammate's key, or `me` for the person who loads the sample records. */
export type Person = (typeof TEAMMATES)[number]['key'] | 'me';
