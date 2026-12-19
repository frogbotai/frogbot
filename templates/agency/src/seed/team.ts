import type { Person } from './people';
import type { Block } from './richText';

export type SampleUpdate = {
  title: string;
  project: string;
  health: 'on-track' | 'at-risk' | 'off-track';
  author: Person;
  draft?: boolean;
  body: Block[];
};

/** Eight weekly updates; the last two are still drafts. */
export const UPDATES: SampleUpdate[] = [
  {
    title: 'Week 5: pricing page in review',
    project: 'WEB',
    health: 'on-track',
    author: 'maya',
    body: [
      'The pricing page is with Ava for review, and the blog templates are half built.',
      'Next week: redirects and the performance audit.',
    ],
  },
  {
    title: 'Accounts API is late again',
    project: 'APP',
    health: 'at-risk',
    author: 'theo',
    body: [
      'Lumen moved the accounts API by another two weeks. Push notifications are on track.',
      'Ask: a call with Marcus to agree a fallback.',
    ],
  },
  {
    title: 'Logo directions landed well',
    project: 'BRD',
    health: 'on-track',
    author: 'sam',
    body: ['Nora picked direction two. Palette sign-off is tomorrow.'],
  },
  {
    title: 'Blocked on vendor API access',
    project: 'PTL',
    health: 'off-track',
    author: 'priya',
    body: [
      'The scheduling vendor has not opened API access after three weeks of asking.',
      'We are building against a mock so the forms keep moving.',
    ],
  },
  {
    title: 'Paused until the budget vote',
    project: 'LMS',
    health: 'at-risk',
    author: 'priya',
    body: [
      'Brightfield paused the project until the district votes on next year’s budget.',
    ],
  },
  {
    title: 'Docs launch this week',
    project: 'DOC',
    health: 'on-track',
    author: 'theo',
    body: [
      'Quick start and code samples are done. Domain switch on launch day.',
    ],
  },
  {
    title: 'Fleet console: first designs',
    project: 'FLT',
    health: 'on-track',
    author: 'jonas',
    draft: true,
    body: ['Status cards are drafted. Workshop with Wes later this week.'],
  },
  {
    title: 'Week 6: redirects plan',
    project: 'WEB',
    health: 'on-track',
    author: 'me',
    draft: true,
    body: ['Draft: agree the redirect plan with marketing before the switch.'],
  },
];

export type SamplePlaybook = {
  title: string;
  category: 'sales' | 'delivery' | 'design' | 'operations' | 'people';
  draft?: boolean;
  body: Block[];
};

/** Six playbooks: "Running a project" is the long one with headings; one is an unpublished draft. */
export const PLAYBOOKS: SamplePlaybook[] = [
  {
    title: 'Running a project',
    category: 'delivery',
    body: [
      'How Pondside runs a client project from signed proposal to handover. Every project follows these steps, sized to fit.',
      '## Kickoff',
      'Hold a kickoff in the first week, with the client’s decision maker in the room. Agree the goal in one sentence, who signs off on what, and how we talk each week.',
      'Create the project, give it a key, add its members and set its start and end dates, so it shows on the timeline.',
      '## Every week',
      'Post an update on the project every Friday: what moved, what is at risk, and what we need from the client. Set the health honestly; at risk is not a failure, silence is.',
      'Log your time daily. Unlogged time is unbilled time.',
      '## Reviews',
      'Show work early and in person. A review ends with a decision written down in the task: approved, changes listed, or a new date.',
      '## Handover',
      'Write handover notes, walk the client through them, and close every open task or move it to a follow-up project. Send the final invoice the same week.',
      '## After the project',
      'Book a 30-minute retro with the team within two weeks. Add what we learned to the playbooks.',
    ],
  },
  {
    title: 'How we run a kickoff',
    category: 'delivery',
    body: [
      'A kickoff takes 90 minutes. Start with the client’s goal in their words, then walk the plan, then agree the weekly rhythm.',
      'Bring the timeline. Leave with names for every sign-off.',
    ],
  },
  {
    title: 'Writing a proposal',
    category: 'sales',
    body: [
      'One page for the problem and the outcome, one for the plan, one for the price. Price by milestone, never by the hour.',
    ],
  },
  {
    title: 'Design critique',
    category: 'design',
    body: [
      'Critique the work, not the person. Start with what the design must do, then say what helps it and what gets in the way.',
    ],
  },
  {
    title: 'Sending invoices',
    category: 'operations',
    body: [
      'Invoice on the first working day of the month, or at a milestone. Bill from logged time, check the lines with the project lead, then mark it sent.',
    ],
  },
  {
    title: 'Onboarding a new teammate',
    category: 'people',
    draft: true,
    body: [
      'Draft: day one, accounts and a buddy; week one, shadow two client calls; month one, own a small project.',
    ],
  },
];

/** Studio-wide facts the assistant always knows, saved as pinned `team` memories. */
export const MEMORIES: string[] = [
  "Pondside Studio bills each client at the client's hourly rate, in USD. Invoices follow the client's payment terms, net 30 unless they say otherwise.",
  'Writing for clients is plain and warm: short sentences, no jargon, and every message ends with the next step and who owns it.',
  'Project updates go out every Friday. A project that turns at risk or off track gets a call with the client the same week, not only an update.',
];
