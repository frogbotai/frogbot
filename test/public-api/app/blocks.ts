import type { Block } from 'frogbot';

export const Hero: Block = {
  slug: 'hero',
  fields: [
    { name: 'title', type: 'text' },
    { type: 'row', fields: [{ name: 'image', type: 'upload', relationTo: 'media' }] },
  ],
};

export const Quote: Block = {
  slug: 'quote',
  fields: [{ name: 'text', type: 'textarea' }],
};
