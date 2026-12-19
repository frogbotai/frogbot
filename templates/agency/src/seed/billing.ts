import type { Person } from './people';

type Stage = 'lead' | 'qualified' | 'proposal' | 'won' | 'lost';

export type SampleDeal = {
  name: string;
  client: string;
  contact?: string;
  stage: Stage;
  amount: number;
  probability: number;
  closeIn: number;
  owner: Person;
};

/** Fourteen deals in every stage but Negotiation, so that column starts empty; one is huge. */
export const DEALS: SampleDeal[] = [
  {
    name: 'Tracking dashboard',
    client: 'Kestrel Freight',
    contact: 'Dana Ruiz',
    stage: 'lead',
    amount: 24000,
    probability: 0.2,
    closeIn: 30,
    owner: 'me',
  },
  {
    name: 'Fleet analytics',
    client: 'Kestrel Freight',
    contact: 'Felix Grant',
    stage: 'lead',
    amount: 150000,
    probability: 0.1,
    closeIn: 75,
    owner: 'me',
  },
  {
    name: 'Online shop',
    client: 'Cedar Row Goods',
    contact: 'Ola Berg',
    stage: 'lead',
    amount: 9000,
    probability: 0.3,
    closeIn: 14,
    owner: 'sam',
  },
  {
    name: 'Portal pilot expansion',
    client: 'Quillstone Health',
    contact: 'Dr. Lena Park',
    stage: 'qualified',
    amount: 40000,
    probability: 0.4,
    closeIn: 45,
    owner: 'priya',
  },
  {
    name: 'Fleet console phase two',
    client: 'Tidewater Robotics',
    contact: 'Wes Hollander',
    stage: 'qualified',
    amount: 85000,
    probability: 0.5,
    closeIn: 60,
    owner: 'theo',
  },
  {
    name: 'Wholesale ordering site',
    client: 'Harbor & Pine',
    contact: 'Nora Fitzgerald',
    stage: 'qualified',
    amount: 32000,
    probability: 0.45,
    closeIn: 40,
    owner: 'maya',
  },
  {
    name: 'Website phase two',
    client: 'Lumen Labs',
    contact: 'Ava Lindqvist',
    stage: 'proposal',
    amount: 48000,
    probability: 0.7,
    closeIn: 10,
    owner: 'me',
  },
  {
    name: 'Next-year learning platform',
    client: 'Brightfield Schools',
    contact: 'Grace Okoye',
    stage: 'proposal',
    amount: 60000,
    probability: 0.35,
    closeIn: 35,
    owner: 'priya',
  },
  {
    name: 'Enterprise design system, three-year agreement',
    client: 'Lumen Labs',
    contact: 'Marcus Bell',
    stage: 'proposal',
    amount: 1250000,
    probability: 0.25,
    closeIn: 90,
    owner: 'me',
  },
  {
    name: 'Mobile app',
    client: 'Lumen Labs',
    contact: 'Marcus Bell',
    stage: 'won',
    amount: 72000,
    probability: 1,
    closeIn: -25,
    owner: 'theo',
  },
  {
    name: 'Docs site',
    client: 'Tidewater Robotics',
    contact: 'Mira Kovac',
    stage: 'won',
    amount: 18000,
    probability: 1,
    closeIn: -30,
    owner: 'theo',
  },
  {
    name: 'Rebrand',
    client: 'Harbor & Pine',
    contact: 'Nora Fitzgerald',
    stage: 'won',
    amount: 26000,
    probability: 1,
    closeIn: -18,
    owner: 'maya',
  },
  {
    name: 'Onboarding flow',
    client: 'Orbit Finance',
    contact: 'Hana Sato',
    stage: 'won',
    amount: 38000,
    probability: 1,
    closeIn: -155,
    owner: 'maya',
  },
  {
    name: 'Growth retainer',
    client: 'Orbit Finance',
    contact: 'Raj Mehta',
    stage: 'lost',
    amount: 45000,
    probability: 0,
    closeIn: -40,
    owner: 'maya',
  },
];

type InvoiceStatus = 'draft' | 'sent' | 'paid' | 'overdue' | 'void';

export type SampleInvoice = {
  client: string;
  project: string;
  status: InvoiceStatus;
  issued?: number;
  due?: number;
  paid?: number;
  lines: Array<{ description: string; hours: number; rate: number }>;
  /** Time entries on the project dated in this window of days are billed on this invoice. */
  bills?: [number, number];
};

/** Twelve invoices: draft, sent, paid, overdue and void, and one due today. */
export const INVOICES: SampleInvoice[] = [
  {
    client: 'Orbit Finance',
    project: 'FIN',
    status: 'paid',
    issued: -95,
    due: -65,
    paid: -70,
    lines: [
      { description: 'Sign-up design', hours: 80, rate: 150 },
      { description: 'Identity checks build', hours: 60, rate: 140 },
    ],
    bills: [-200, -95],
  },
  {
    client: 'Orbit Finance',
    project: 'FIN',
    status: 'paid',
    issued: -72,
    due: -42,
    paid: -44,
    lines: [
      { description: 'Usability tests and handover', hours: 40, rate: 150 },
    ],
    bills: [-95, -60],
  },
  {
    client: 'Brightfield Schools',
    project: 'LMS',
    status: 'paid',
    issued: -48,
    due: -18,
    paid: -20,
    lines: [
      { description: 'Catalog audit and grading design', hours: 70, rate: 140 },
    ],
  },
  {
    client: 'Lumen Labs',
    project: 'WEB',
    status: 'paid',
    issued: -28,
    due: 2,
    paid: -6,
    lines: [
      { description: 'Discovery and site map', hours: 40, rate: 150 },
      { description: 'Homepage copy', hours: 24, rate: 120 },
    ],
    bills: [-60, -21],
  },
  {
    client: 'Quillstone Health',
    project: 'PTL',
    status: 'paid',
    issued: -60,
    due: -30,
    paid: -32,
    lines: [
      { description: 'Research and booking flow design', hours: 90, rate: 150 },
    ],
  },
  {
    client: 'Lumen Labs',
    project: 'WEB',
    status: 'sent',
    issued: -7,
    due: 23,
    lines: [
      { description: 'Design system and pricing page', hours: 64, rate: 150 },
      { description: 'Blog templates', hours: 30, rate: 140 },
    ],
  },
  {
    client: 'Harbor & Pine',
    project: 'BRD',
    status: 'sent',
    issued: -15,
    due: 0,
    lines: [{ description: 'Logo directions', hours: 36, rate: 135 }],
  },
  {
    client: 'Lumen Labs',
    project: 'APP',
    status: 'overdue',
    issued: -40,
    due: -10,
    lines: [
      { description: 'Account screens and sign-in', hours: 72, rate: 145 },
    ],
  },
  {
    client: 'Quillstone Health',
    project: 'PTL',
    status: 'overdue',
    issued: -75,
    due: -15,
    lines: [{ description: 'Interviews and discovery', hours: 40, rate: 150 }],
  },
  {
    client: 'Brightfield Schools',
    project: 'LMS',
    status: 'void',
    issued: -50,
    due: -20,
    lines: [
      { description: 'Course pages (sent in error)', hours: 20, rate: 140 },
    ],
  },
  {
    client: 'Tidewater Robotics',
    project: 'DOC',
    status: 'draft',
    lines: [
      { description: 'Quick start and code samples', hours: 48, rate: 140 },
    ],
  },
  {
    client: 'Tidewater Robotics',
    project: 'FLT',
    status: 'draft',
    lines: [{ description: 'Operator research', hours: 12, rate: 145 }],
  },
];

/** How many time entries each project gets: 150 in all, and more than 60 on WEB. */
export const TIME_PER_PROJECT: Record<string, number> = {
  WEB: 65,
  APP: 12,
  TRK: 6,
  BRD: 14,
  PTL: 20,
  DOC: 14,
  FLT: 9,
  LMS: 4,
  FIN: 6,
};

/** What people write on a time entry. */
export const TIME_NOTES = [
  'Design review',
  'Client call',
  'Build',
  'Code review',
  'Copy edits',
  'Bug fixes',
  'Planning',
  'Prototype',
  'QA pass',
  'Workshop prep',
];

/** Minutes a time entry lasts, cycled through. */
export const TIME_MINUTES = [30, 45, 60, 90, 120, 150, 180, 240, 75, 105];
