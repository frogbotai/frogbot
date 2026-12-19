import type { Person } from './people';

export type SampleClient = {
  name: string;
  logo?: string;
  lifecycle: 'lead' | 'active' | 'paused' | 'past';
  industry?: string;
  website?: string;
  owner?: Person;
  rating?: number;
  sinceDaysAgo?: number;
  billingEmail?: string;
  phone?: string;
  brandColor?: string;
  street?: string;
  city?: string;
  region?: string;
  postalCode?: string;
  country?: string;
  taxId?: string;
  paymentTerms?: 'on-receipt' | 'net-15' | 'net-30' | 'net-60';
  hourlyRate?: number;
  notes?: string;
  contacts: Array<{ name: string; email: string; jobTitle: string }>;
};

/** Eight clients: Lumen Labs has every field filled, Cedar Row Goods almost none. */
export const CLIENTS: SampleClient[] = [
  {
    name: 'Lumen Labs',
    hourlyRate: 150,
    logo: 'lumen-labs.webp',
    lifecycle: 'active',
    industry: 'Software',
    website: 'https://lumenlabs.example.com',
    owner: 'me',
    rating: 5,
    sinceDaysAgo: 700,
    billingEmail: 'billing@lumenlabs.example.com',
    phone: '+14155550123',
    brandColor: '#6E56CF',
    street: '410 Townsend Street',
    city: 'San Francisco',
    region: 'CA',
    postalCode: '94107',
    country: 'United States',
    taxId: 'US 94-1234567',
    paymentTerms: 'net-30',
    notes:
      'Our longest client. Phase two of the site is signed; the mobile app is behind on their API work.',
    contacts: [
      {
        name: 'Ava Lindqvist',
        email: 'ava@lumenlabs.example.com',
        jobTitle: 'Head of marketing',
      },
      {
        name: 'Marcus Bell',
        email: 'marcus@lumenlabs.example.com',
        jobTitle: 'CTO',
      },
    ],
  },
  {
    name: 'Harbor & Pine',
    hourlyRate: 135,
    logo: 'harbor-and-pine.webp',
    lifecycle: 'active',
    industry: 'Retail',
    website: 'https://harborandpine.example.com',
    owner: 'maya',
    rating: 4,
    sinceDaysAgo: 120,
    billingEmail: 'accounts@harborandpine.example.com',
    paymentTerms: 'net-15',
    contacts: [
      {
        name: 'Nora Fitzgerald',
        email: 'nora@harborandpine.example.com',
        jobTitle: 'Founder',
      },
      {
        name: 'Eli Brooks',
        email: 'eli@harborandpine.example.com',
        jobTitle: 'Store operations',
      },
    ],
  },
  {
    name: 'Quillstone Health',
    hourlyRate: 150,
    logo: 'quillstone-health.webp',
    lifecycle: 'active',
    industry: 'Healthcare',
    website: 'https://quillstone.example.com',
    owner: 'priya',
    rating: 3,
    sinceDaysAgo: 210,
    billingEmail: 'ap@quillstone.example.com',
    paymentTerms: 'net-60',
    contacts: [
      {
        name: 'Dr. Lena Park',
        email: 'lena@quillstone.example.com',
        jobTitle: 'Medical director',
      },
      {
        name: 'Omar Haddad',
        email: 'omar@quillstone.example.com',
        jobTitle: 'IT manager',
      },
    ],
  },
  {
    name: 'Brightfield Schools',
    hourlyRate: 140,
    logo: 'brightfield-schools.webp',
    lifecycle: 'paused',
    industry: 'Education',
    website: 'https://brightfield.example.com',
    owner: 'priya',
    rating: 4,
    sinceDaysAgo: 400,
    billingEmail: 'finance@brightfield.example.com',
    contacts: [
      {
        name: 'Grace Okoye',
        email: 'grace@brightfield.example.com',
        jobTitle: 'Superintendent',
      },
      {
        name: 'Tom Reyes',
        email: 'tom@brightfield.example.com',
        jobTitle: 'Curriculum lead',
      },
    ],
  },
  {
    name: 'Kestrel Freight',
    hourlyRate: 150,
    logo: 'kestrel-freight.webp',
    lifecycle: 'lead',
    industry: 'Logistics',
    website: 'https://kestrelfreight.example.com',
    owner: 'me',
    contacts: [
      {
        name: 'Dana Ruiz',
        email: 'dana@kestrelfreight.example.com',
        jobTitle: 'VP operations',
      },
      {
        name: 'Felix Grant',
        email: 'felix@kestrelfreight.example.com',
        jobTitle: 'Dispatch manager',
      },
    ],
  },
  {
    name: 'Orbit Finance',
    hourlyRate: 150,
    logo: 'orbit-finance.webp',
    lifecycle: 'past',
    industry: 'Finance',
    website: 'https://orbitfinance.example.com',
    owner: 'maya',
    rating: 5,
    sinceDaysAgo: 900,
    billingEmail: 'billing@orbitfinance.example.com',
    contacts: [
      {
        name: 'Hana Sato',
        email: 'hana@orbitfinance.example.com',
        jobTitle: 'Product lead',
      },
      {
        name: 'Raj Mehta',
        email: 'raj@orbitfinance.example.com',
        jobTitle: 'Head of growth',
      },
    ],
  },
  {
    name: 'Cedar Row Goods',
    lifecycle: 'lead',
    contacts: [
      {
        name: 'Ola Berg',
        email: 'ola@cedarrow.example.com',
        jobTitle: 'Owner',
      },
      {
        name: 'Ines Duarte',
        email: 'ines@cedarrow.example.com',
        jobTitle: 'Marketing',
      },
    ],
  },
  {
    name: 'Tidewater Robotics',
    hourlyRate: 145,
    logo: 'tidewater-robotics.webp',
    lifecycle: 'active',
    industry: 'Robotics',
    website: 'https://tidewater.example.com',
    owner: 'theo',
    rating: 4,
    sinceDaysAgo: 60,
    billingEmail: 'invoices@tidewater.example.com',
    paymentTerms: 'net-30',
    contacts: [
      {
        name: 'Wes Hollander',
        email: 'wes@tidewater.example.com',
        jobTitle: 'Engineering manager',
      },
      {
        name: 'Mira Kovac',
        email: 'mira@tidewater.example.com',
        jobTitle: 'Developer relations',
      },
    ],
  },
];
