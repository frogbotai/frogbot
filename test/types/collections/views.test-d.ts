import type { CollectionConfig, CollectionView, GalleryView, TimelineView } from 'frogbot';

export const companies: CollectionConfig = {
  slug: 'companies',
  admin: {
    useAsThumbnail: 'logo',
    views: [
      { type: 'gallery', label: 'Logos', thumbnailFit: 'contain' },
      { type: 'board', groupBy: 'lifecycle', useAsThumbnail: false },
    ],
  },
  fields: [
    { name: 'logo', type: 'upload', relationTo: 'media' },
    { name: 'lifecycle', type: 'select', options: ['lead'] },
  ],
};

export const gallery: GalleryView = {
  type: 'gallery',
  useAsThumbnail: 'photo',
  thumbnailFit: 'cover',
  defaultFields: ['industry', 'owner'],
  components: {
    afterCards: ['/After#After'],
    beforeCards: ['/Before#Before'],
    Card: '/CompanyCard#CompanyCard',
    NoResults: '/Empty#Empty',
  },
};

// @ts-expect-error The board's card image is useAsThumbnail; cover is gone.
export const boardCover: CollectionView = { type: 'board', cover: 'photo' };

// @ts-expect-error true is not a field name; leave useAsThumbnail unset for the collection's.
export const thumbnailTrue: CollectionView = { type: 'gallery', useAsThumbnail: true };

// @ts-expect-error thumbnailFit is 'cover' or 'contain'.
export const thumbnailFill: CollectionView = { type: 'gallery', thumbnailFit: 'fill' };

// @ts-expect-error Lists draw no cards.
export const listThumbnail: CollectionView = { type: 'list', useAsThumbnail: 'photo' };

// @ts-expect-error Lists draw no cards.
export const listFit: CollectionView = { type: 'list', thumbnailFit: 'contain' };

export const calendarThumbnail: CollectionView = {
  type: 'calendar',
  start: 'due',
  // @ts-expect-error Calendars draw no cards.
  useAsThumbnail: 'photo',
};

export const calendarFit: CollectionView = {
  type: 'calendar',
  start: 'due',
  // @ts-expect-error Calendars draw no cards.
  thumbnailFit: 'contain',
};

export const galleryColumns: CollectionView = {
  type: 'gallery',
  // @ts-expect-error A gallery has no columns.
  components: { beforeColumns: [] },
};

export const timeline: TimelineView = {
  type: 'timeline',
  slug: 'timeline',
  start: 'startDate',
  end: 'dueDate',
  groupBy: 'project',
  collapsed: ['archived'],
  color: 'status',
  modes: ['week', 'month', 'day'],
  defaultMode: 'month',
  defaultFields: ['title', 'status'],
  defaultSort: '-priority',
  components: {
    Loading: '/Loading#Loading',
    afterTimeline: ['/After#After'],
    beforeTimeline: ['/Before#Before'],
    Bar: '/TaskBar#TaskBar',
  },
};

// @ts-expect-error A timeline needs a start date field.
export const timelineNoStart: CollectionView = { type: 'timeline', end: 'dueDate' };

export const timelineQuarter: CollectionView = {
  type: 'timeline',
  start: 'startDate',
  modes: ['week', 'month', 'quarter'],
  defaultMode: 'auto',
};

export const timelineYear: CollectionView = {
  type: 'timeline',
  start: 'startDate',
  // @ts-expect-error Modes are day, week, month and quarter.
  modes: ['year'],
};

export const calendarAuto: CollectionView = {
  type: 'calendar',
  start: 'due',
  // @ts-expect-error Only the timeline fits itself to the work.
  defaultMode: 'auto',
};

export const calendarQuarter: CollectionView = {
  type: 'calendar',
  start: 'due',
  // @ts-expect-error The calendar has no quarter.
  modes: ['quarter'],
};

export const board: CollectionView = {
  type: 'board',
  groupBy: 'status',
  collapsed: ['done'],
  color: 'priority',
  pagination: { defaultLimit: 25, limits: [25, 50] },
  components: { Loading: '/Loading#Loading' },
};

export const calendarModes: CollectionView = {
  type: 'calendar',
  start: 'due',
  modes: ['week', 'day'],
  defaultMode: 'day',
};

export const calendarPagination: CollectionView = {
  type: 'calendar',
  start: 'due',
  // @ts-expect-error A calendar loads its whole range; it has no pages.
  pagination: { defaultLimit: 25 },
};

export const timelineScales: CollectionView = {
  type: 'timeline',
  start: 'startDate',
  // @ts-expect-error Scales are now modes.
  scales: ['week'],
};

export const listSearchable: CollectionView = {
  type: 'list',
  // @ts-expect-error Search uses the collection's search config.
  searchableFields: ['title'],
};

export const listLoading: CollectionView = {
  type: 'list',
  // @ts-expect-error The list renders on the server; it has no loading state.
  components: { Loading: '/Loading#Loading' },
};

export const boardSummary: CollectionView = {
  type: 'board',
  // @ts-expect-error Summaries are a list footer.
  summary: { amount: 'sum' },
};

export const timelinePagination: CollectionView = {
  type: 'timeline',
  start: 'startDate',
  // @ts-expect-error A timeline loads its visible range; it has no pages.
  pagination: { defaultLimit: 50 },
};

export const timelineSearchable: CollectionView = {
  type: 'timeline',
  start: 'startDate',
  // @ts-expect-error Search uses the collection's search config.
  searchableFields: ['title'],
};

export const timelineMinimal: TimelineView = { type: 'timeline', start: 'startDate' };
