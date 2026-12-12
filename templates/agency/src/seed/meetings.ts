import type { Person } from './people';

type MeetingType = 'client-call' | 'internal' | 'workshop' | 'review';

export type SampleMeeting = {
  title: string;
  type: MeetingType;
  day: number;
  hour: number;
  minute: number;
  /** Minutes long. */
  minutes: number;
  client?: string;
  project?: string;
  attendees: Person[];
  contacts?: string[];
  location?: string;
  link?: string;
};

function m(
  title: string,
  type: MeetingType,
  [day, hour, minute]: [number, number, number],
  minutes: number,
  attendees: Person[],
  more: Partial<SampleMeeting> = {},
): SampleMeeting {
  return { title, type, day, hour, minute, minutes, attendees, ...more };
}

const call = 'https://meet.example.com/pondside';

/**
 * Thirty meetings around today: three today, two that overlap tomorrow, a 15-minute call, a
 * two-day workshop that sits in the all-day row, and one before work hours.
 */
export const MEETINGS: SampleMeeting[] = [
  m(
    'Studio stand-up',
    'internal',
    [0, 9, 30],
    15,
    ['me', 'maya', 'theo', 'priya', 'sam', 'jonas'],
    { link: call },
  ),
  m('Pricing page review', 'review', [0, 13, 0], 60, ['me', 'maya'], {
    client: 'Lumen Labs',
    project: 'WEB',
    contacts: ['Ava Lindqvist'],
  }),
  m(
    'Quillstone vendor check-in',
    'client-call',
    [0, 16, 0],
    30,
    ['priya', 'theo'],
    {
      client: 'Quillstone Health',
      project: 'PTL',
      contacts: ['Omar Haddad'],
      link: call,
    },
  ),
  m(
    'Push notifications demo',
    'review',
    [1, 10, 0],
    60,
    ['theo', 'jonas', 'me'],
    { client: 'Lumen Labs', project: 'APP', contacts: ['Marcus Bell'] },
  ),
  m('Palette sign-off', 'client-call', [1, 10, 30], 60, ['maya', 'sam'], {
    client: 'Harbor & Pine',
    project: 'BRD',
    contacts: ['Nora Fitzgerald'],
    link: call,
  }),
  m('Kestrel intro call', 'client-call', [1, 15, 0], 15, ['me'], {
    client: 'Kestrel Freight',
    project: 'TRK',
    contacts: ['Dana Ruiz'],
    link: call,
  }),
  m(
    'Early call with the Berlin printer',
    'client-call',
    [2, 7, 30],
    30,
    ['maya'],
    { client: 'Harbor & Pine', project: 'BRD', link: call },
  ),
  m('Docs launch go/no-go', 'review', [2, 11, 0], 45, ['theo', 'me', 'priya'], {
    client: 'Tidewater Robotics',
    project: 'DOC',
    contacts: ['Wes Hollander'],
  }),
  m(
    'Fleet console design workshop',
    'workshop',
    [3, 9, 0],
    32 * 60,
    ['jonas', 'sam', 'theo'],
    {
      client: 'Tidewater Robotics',
      project: 'FLT',
      contacts: ['Wes Hollander', 'Mira Kovac'],
      location: 'Tidewater HQ, Pier 9',
    },
  ),
  m(
    'Studio stand-up',
    'internal',
    [1, 9, 30],
    15,
    ['me', 'maya', 'theo', 'priya', 'sam', 'jonas'],
    { link: call },
  ),
  m(
    'Studio stand-up',
    'internal',
    [2, 9, 30],
    15,
    ['me', 'maya', 'theo', 'priya', 'sam', 'jonas'],
    { link: call },
  ),
  m('Patient portal steering', 'client-call', [4, 14, 0], 60, ['priya', 'me'], {
    client: 'Quillstone Health',
    project: 'PTL',
    contacts: ['Dr. Lena Park'],
  }),
  m('Design critique', 'internal', [4, 16, 0], 60, ['maya', 'sam']),
  m('Blog templates walkthrough', 'review', [5, 11, 0], 30, ['theo', 'maya'], {
    client: 'Lumen Labs',
    project: 'WEB',
  }),
  m('Shop proposal call', 'client-call', [6, 12, 0], 30, ['sam'], {
    client: 'Cedar Row Goods',
    project: 'SHP',
    contacts: ['Ola Berg'],
    link: call,
  }),
  m('Monthly planning', 'internal', [7, 10, 0], 90, ['me', 'maya', 'priya'], {
    location: 'Studio',
  }),
  m('Packaging review', 'review', [8, 14, 0], 60, ['sam', 'maya'], {
    client: 'Harbor & Pine',
    project: 'BRD',
    contacts: ['Nora Fitzgerald', 'Eli Brooks'],
  }),
  m('Brightfield budget update', 'client-call', [9, 15, 30], 30, ['priya'], {
    client: 'Brightfield Schools',
    project: 'LMS',
    contacts: ['Grace Okoye'],
    link: call,
  }),
  m('Telemetry spike review', 'internal', [10, 13, 0], 45, ['theo', 'jonas']),
  m(
    'Lumen quarterly business review',
    'client-call',
    [12, 10, 0],
    90,
    ['me', 'maya', 'theo'],
    { client: 'Lumen Labs', contacts: ['Ava Lindqvist', 'Marcus Bell'] },
  ),
  m(
    'Accessibility workshop',
    'workshop',
    [14, 9, 30],
    180,
    ['sam', 'maya', 'jonas'],
    { location: 'Studio' },
  ),
  m(
    'Studio stand-up',
    'internal',
    [-1, 9, 30],
    15,
    ['me', 'maya', 'theo', 'priya', 'sam', 'jonas'],
    { link: call },
  ),
  m(
    'Logo directions presentation',
    'review',
    [-3, 11, 0],
    60,
    ['sam', 'maya'],
    { client: 'Harbor & Pine', project: 'BRD', contacts: ['Nora Fitzgerald'] },
  ),
  m('Sprint retro', 'internal', [-2, 16, 0], 45, ['theo', 'jonas', 'sam']),
  m(
    'Booking flow handoff',
    'review',
    [-5, 14, 0],
    60,
    ['sam', 'jonas', 'priya'],
    { client: 'Quillstone Health', project: 'PTL' },
  ),
  m(
    'Fleet console kickoff',
    'client-call',
    [-6, 10, 0],
    60,
    ['jonas', 'theo', 'me'],
    {
      client: 'Tidewater Robotics',
      project: 'FLT',
      contacts: ['Wes Hollander'],
    },
  ),
  m('Hiring sync', 'internal', [-7, 15, 0], 30, ['me', 'priya']),
  m(
    'Lumen app API escalation',
    'client-call',
    [-8, 17, 0],
    30,
    ['theo', 'me'],
    {
      client: 'Lumen Labs',
      project: 'APP',
      contacts: ['Marcus Bell'],
      link: call,
    },
  ),
  m('Orbit Finance check-in', 'client-call', [-9, 11, 30], 30, ['maya'], {
    client: 'Orbit Finance',
    contacts: ['Hana Sato'],
    link: call,
  }),
  m(
    'Discovery workshop',
    'workshop',
    [-34, 9, 0],
    240,
    ['maya', 'me', 'theo'],
    {
      client: 'Lumen Labs',
      project: 'WEB',
      contacts: ['Ava Lindqvist'],
      location: 'Lumen Labs, 410 Townsend',
    },
  ),
];
