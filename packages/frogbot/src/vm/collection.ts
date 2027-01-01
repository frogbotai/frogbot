import type { CollectionConfig } from '../collections/config/types.js';

export const VMS_SLUG = 'vms';

export const VM_STATES = [
  'provisioning',
  'running',
  'paused',
  'stopped',
  'failed',
  'lost',
] as const;

/** The hidden `vms` collection. Only `frogbot.vm` reads and writes it. */
export function vmsCollection(): CollectionConfig {
  return {
    slug: VMS_SLUG,
    versions: false,
    authorship: false,
    custom: { frogbot: { internal: true } },
    typescript: { interface: 'FrogBotVMRecord' },
    admin: { hidden: true },
    graphQL: false,
    access: {
      create: () => false,
      read: () => false,
      update: () => false,
      delete: () => false,
    },
    fields: [
      { name: 'id', type: 'text', required: true },
      { name: 'owner', type: 'text', index: true },
      { name: 'contextRefs', type: 'text', hasMany: true, index: true, defaultValue: [] },
      { name: 'environment', type: 'text' },
      { name: 'machine', type: 'json' },
      { name: 'branchOf', type: 'text' },
      { name: 'binding', type: 'json' },
      {
        name: 'state',
        type: 'select',
        required: true,
        options: [...VM_STATES],
        defaultValue: 'provisioning',
      },
      { name: 'stateReason', type: 'text' },
      { name: 'unsaved', type: 'json' },
    ],
  };
}
