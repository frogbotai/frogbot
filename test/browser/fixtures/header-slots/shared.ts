export const tasksSlug = 'tasks';
export const filesSlug = 'files';

/** Every slot the header row and the view frame render, as the stub's `data-slot` name. */
export const slots = {
  rootHeader: 'root header',
  rootActions: 'root actions',
  listActions: 'list actions',
  boardActions: 'board actions',
  editActions: 'edit actions',
  description: 'description',
  beforeView: 'before view',
  toolbar: 'toolbar',
  createButton: 'create button',
  menuItem: 'menu item',
  beforeTable: 'before table',
  afterTable: 'after table',
  afterView: 'after view',
  noResults: 'no results',
  beforeNav: 'before nav',
  afterNav: 'after nav',
  beforeNavSlot: 'before nav slot',
  afterNavSlot: 'after nav slot',
  beforeAccountMenu: 'before account menu',
  afterAccountMenu: 'after account menu',
} as const;
