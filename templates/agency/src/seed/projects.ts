import type { Person } from './people';

export type SampleProject = {
  key: string;
  name: string;
  client: string;
  cover: string;
  status: 'planned' | 'active' | 'on-hold' | 'done';
  health: 'on-track' | 'at-risk' | 'off-track';
  lead: Person;
  members: Person[];
  /** Days from today; both unset leaves the project undated, for the Unscheduled tray. */
  start?: number;
  end?: number;
  budget: number;
  description: string;
};

/**
 * Ten projects: every status, one at risk, one off track, one with no dates (TRK) and one ending
 * this week (DOC). WEB is the big one, with more than 60 time entries.
 */
export const PROJECTS: SampleProject[] = [
  {
    key: 'WEB',
    name: 'Website relaunch',
    client: 'Lumen Labs',
    cover: 'website-relaunch.webp',
    status: 'active',
    health: 'on-track',
    lead: 'maya',
    members: ['me', 'maya', 'theo', 'sam'],
    start: -35,
    end: 21,
    budget: 48000,
    description:
      'A faster homepage, a clearer pricing page and a blog the marketing team runs on its own.',
  },
  {
    key: 'APP',
    name: 'Mobile app',
    client: 'Lumen Labs',
    cover: 'mobile-app.webp',
    status: 'active',
    health: 'at-risk',
    lead: 'theo',
    members: ['theo', 'jonas', 'sam'],
    start: -20,
    end: 45,
    budget: 72000,
    description:
      'iOS and Android apps for Lumen customers. At risk: their API for accounts is three weeks late.',
  },
  {
    key: 'BRD',
    name: 'Rebrand',
    client: 'Harbor & Pine',
    cover: 'rebrand.webp',
    status: 'active',
    health: 'on-track',
    lead: 'sam',
    members: ['sam', 'maya'],
    start: -14,
    end: 28,
    budget: 26000,
    description: 'A new logo, palette and packaging for twelve coastal stores.',
  },
  {
    key: 'PTL',
    name: 'Patient portal',
    client: 'Quillstone Health',
    cover: 'patient-portal.webp',
    status: 'active',
    health: 'off-track',
    lead: 'priya',
    members: ['priya', 'jonas', 'theo'],
    start: -42,
    end: 10,
    budget: 95000,
    description:
      'Booking, forms and payments for patients. Off track: the vendor still has not opened API access.',
  },
  {
    key: 'LMS',
    name: 'Learning platform',
    client: 'Brightfield Schools',
    cover: 'learning-platform.webp',
    status: 'on-hold',
    health: 'at-risk',
    lead: 'priya',
    members: ['priya', 'sam'],
    start: -60,
    end: 60,
    budget: 54000,
    description:
      'Course pages and grading for 30 schools. On hold until the district approves next year’s budget.',
  },
  {
    key: 'TRK',
    name: 'Tracking dashboard',
    client: 'Kestrel Freight',
    cover: 'tracking-dashboard.webp',
    status: 'planned',
    health: 'on-track',
    lead: 'me',
    members: ['me', 'jonas'],
    budget: 24000,
    description:
      'A live map of every truck for dispatchers. Dates wait on the signed proposal.',
  },
  {
    key: 'FIN',
    name: 'Onboarding flow',
    client: 'Orbit Finance',
    cover: 'onboarding-flow.webp',
    status: 'done',
    health: 'on-track',
    lead: 'maya',
    members: ['maya', 'theo'],
    start: -150,
    end: -70,
    budget: 38000,
    description: 'Sign-up and identity checks in under three minutes.',
  },
  {
    key: 'SHP',
    name: 'Online shop',
    client: 'Cedar Row Goods',
    cover: 'online-shop.webp',
    status: 'planned',
    health: 'on-track',
    lead: 'sam',
    members: ['sam'],
    start: 30,
    end: 75,
    budget: 9000,
    description:
      'A small shop for handmade goods, if the proposal is accepted.',
  },
  {
    key: 'DOC',
    name: 'Docs site',
    client: 'Tidewater Robotics',
    cover: 'docs-site.webp',
    status: 'active',
    health: 'on-track',
    lead: 'theo',
    members: ['theo', 'me'],
    start: -25,
    end: 2,
    budget: 18000,
    description: 'Developer docs with live code samples. Launches this week.',
  },
  {
    key: 'FLT',
    name: 'Fleet console',
    client: 'Tidewater Robotics',
    cover: 'fleet-console.webp',
    status: 'active',
    health: 'on-track',
    lead: 'jonas',
    members: ['jonas', 'theo'],
    start: -5,
    end: 40,
    budget: 61000,
    description: 'One screen to watch and update every robot in the field.',
  },
];
