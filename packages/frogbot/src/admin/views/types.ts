import type * as Payload from 'payload';
import type { ClientField } from 'payload';

import type { Field } from '../../fields/config/types.js';
import type { FrogBotTypes } from '../../types/generated.js';
import type { Sort, Where } from '../../types/payload.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { AdminIcon, FrogBotComponent } from '../types.js';
import type { SummaryOperation } from './summary.js';

type WithoutPayload<T> = Omit<T, 'payload'>;

type WithoutPayloadOrGlobal<T> = Omit<T, 'globalConfig' | 'payload'>;

/** Decides whether the signed-in user sees a view. A view nobody can see is left out of the tabs. */
export type ViewAccess = (args: { req: FrogBotRequest }) => boolean | Promise<boolean>;

/** The view's fixed filter. Plain data, so a view can be stored as a record. */
export type ViewFilter = Where;

/** The component slots every view type takes. */
export type ViewComponents = {
  /** Buttons in the view's header, beside the title. Only the first view's show on the list. */
  actions?: FrogBotComponent[];
  /** Below the view. */
  afterView?: FrogBotComponent[];
  /** Above the view, under its controls. */
  beforeView?: FrogBotComponent[];
  /** Items in the view's ⋯ menu. */
  menuItems?: FrogBotComponent[];
  /**
   * Replaces every empty state the view shows: no records yet, nothing matching the search or
   * filters, or nothing in the range. On the list it receives `reason`: `'none'`, `'search'` or
   * `'filters'`.
   * @default a message that says why, with one next step
   */
  NoResults?: FrogBotComponent;
  /** Controls in the view's toolbar, before Filters. */
  toolbar?: FrogBotComponent[];
};

/** The slot of the views that load their records in the browser: board, calendar and timeline. */
export type LoadingComponents = {
  /**
   * Replaces the view's skeleton while its first records load.
   * @default the view's own skeleton
   */
  Loading?: FrogBotComponent;
};

/** How many records a page holds, for the views that page: list, board and gallery. */
export type ViewPagination = {
  /**
   * Records per page (list, gallery) or per column page (board) for a user who hasn't picked.
   * @default 50 (gallery: 25)
   */
  defaultLimit?: number;
  /**
   * The page sizes people can pick on the list. Must include `defaultLimit`.
   * @default Payload's [5, 10, 25, 50, 100]
   */
  limits?: number[];
};

/** The keys every view type takes. */
export type ViewConfig = {
  /**
   * Who sees the view. Runs on the server for each request.
   * @default everyone who can read the collection
   */
  access?: ViewAccess;
  /**
   * The fields the view shows by default: list columns, card and chip lines, or a timeline bar's
   * hover card (the first also inside wide bars), in order. People can change them; their choice is saved per user and view.
   * @default the collection's first fields
   * @example ['title', 'assignee', 'dueDate']
   */
  defaultFields?: string[];
  /**
   * The order records open in, as a field name with `-` for descending. A list and board's
   * sort control starts here; a timeline orders the bars within each band by it.
   * @default Payload's default sort
   * @example '-createdAt'
   */
  defaultSort?: Sort;
  /**
   * A fixed filter ANDed into everything the view loads, on top of the person's own filters.
   * Plain data: a `Where` object, never a function.
   * @example { status: { not_equals: 'archived' } }
   */
  filter?: ViewFilter;
  /** Group title. Only sibling views in this group share a tab strip, search and filters. */
  group?: string;
  /** Hide creation in this view's toolbar, empty state and board or list. Leaves access unchanged. */
  hideCreate?: boolean;
  /** The view's tab icon, by name. @default the view type's icon */
  icon?: AdminIcon;
  /** The view's tab label. @default the view type, such as `Board` */
  label?: string;
  /**
   * The view's URL segment, unique within the collection. `edit` is reserved, and `list` is kept
   * for the list view.
   * @default the view type, such as `board`
   */
  slug?: string;
};

export type ListView = ViewConfig & {
  /**
   * A select or radio field whose option color marks each row's left edge with a pill. Same key
   * as the board, calendar and timeline. An empty or unlisted value draws no pill.
   * @default no mark
   */
  color?: string;
  /** Components that fill the view's slots or replace its parts. */
  components?: ViewComponents & {
    /** Below the table. */
    afterTable?: FrogBotComponent[];
    /** Above the table. */
    beforeTable?: FrogBotComponent[];
  };
  /**
   * Lets people edit cells in place, without opening the record. `true` makes every writable
   * column of a supported type editable; an array names the fields (names or dot paths) that are.
   * Text, textarea, email, number, select, checkbox, date, single relationships and FrogBot's
   * field kinds edit in the cell; other fields, `hasMany` fields and the linked first column open
   * the record.
   * @default false
   */
  editable?: boolean | string[];
  /**
   * The field the list opens grouped by, as on a board. A person's own grouping wins.
   * @default not grouped
   */
  groupBy?: string;
  /**
   * `false` hides the "+ Add" rows at the end of the list and of each group. New rows take the
   * fields' `defaultValue`s, then the filters' values, then the group's. Same key as the board.
   * @default on when the person can create
   */
  inlineAdd?: false;
  /** Rows per page and the sizes people can pick. */
  pagination?: ViewPagination;
  /**
   * The height rows start at: `'compact'` 32 px, `'default'` 36 px, `'tall'` 56 px with text on
   * two lines, or a number of pixels, rounded and clamped to 28–128. People can pick their own
   * height, which is saved per user and view until this key changes.
   * @default 'default'
   */
  rowHeight?: 'compact' | 'default' | 'tall' | number;
  /**
   * Each column's default footer total, keyed by field path, such as `{ amount: 'sum' }`. Number
   * fields take every operation, date fields `count`, `min` and `max`, other fields `count`.
   * People can change a column's total; their choice is saved per user and view.
   * @default no totals
   */
  summary?: Record<string, SummaryOperation>;
  type: 'list';
};

/** The keys every view that draws cards shares: board and gallery. */
export type CardViewConfig = {
  /**
   * Card image for this view only: an upload field, overriding the collection's `useAsThumbnail`,
   * or `false` for no image on this view's cards.
   * @default the collection's `useAsThumbnail`
   */
  useAsThumbnail?: false | string;
  /**
   * `cover` fills and crops, for photos; `contain` fits without cropping, for logos.
   * @default 'cover'
   */
  thumbnailFit?: 'contain' | 'cover';
};

export type BoardView = ViewConfig &
  CardViewConfig & {
    /**
     * Column values collapsed to a strip for a user who hasn't chosen. Their own choice then wins
     * until "Reset to default".
     * @default none
     * @example ['done']
     */
    collapsed?: string[];
    /**
     * A select or radio field whose option color marks each card's left edge. Same key as the
     * calendar and timeline.
     * @default no mark
     */
    color?: string;
    /** Components that fill the view's slots or replace its parts. */
    components?: ViewComponents &
      LoadingComponents & {
        /** After the last column. */
        afterColumns?: FrogBotComponent[];
        /** Before the first column. */
        beforeColumns?: FrogBotComponent[];
        /** Replaces each card's body. It receives the document as `row`. */
        Card?: FrogBotComponent;
        /** Replaces each column header. It receives `column` and `count`. */
        ColumnHeader?: FrogBotComponent;
      };
    /**
     * The field each card's column comes from: a select, radio, checkbox, single relationship or
     * another groupable field. People can switch it.
     * @default none; the board asks the person to pick a field
     */
    groupBy?: string;
    /**
     * `false` makes "+ Add" open the create form instead of a card typed in the column. Same key
     * as the list.
     * @default on when a card can be saved from its title
     */
    inlineAdd?: false;
    /** Cards per column page; more load as a column scrolls. */
    pagination?: ViewPagination;
    type: 'board';
  };

export type GalleryView = ViewConfig &
  CardViewConfig & {
    /** Components that fill the view's slots or replace its parts. */
    components?: ViewComponents & {
      /** After the cards. */
      afterCards?: FrogBotComponent[];
      /** Before the cards. */
      beforeCards?: FrogBotComponent[];
      /** Replaces each card's body. It receives the document as `row`. */
      Card?: FrogBotComponent;
    };
    /** Cards per page. */
    pagination?: ViewPagination;
    type: 'gallery';
  };

export type CalendarMode = 'day' | 'month' | 'week';

export type CalendarView = ViewConfig & {
  /**
   * A select or radio field whose option colors tint each event.
   * @default no tint
   */
  color?: string;
  /** Components that fill the view's slots or replace its parts. */
  components?: ViewComponents &
    LoadingComponents & {
      /** Below the calendar. */
      afterCalendar?: FrogBotComponent[];
      /** Above the calendar. */
      beforeCalendar?: FrogBotComponent[];
      /**
       * Replaces each event's body. It receives `CalendarEventProps`: the document as `row`, its
       * `timeLabel` in the viewer's clock, and the chip's `layout`.
       */
      Event?: FrogBotComponent;
    };
  /**
   * The mode a user who hasn't chosen opens on. Must be one of `modes`.
   * @default the first of `modes`
   */
  defaultMode?: CalendarMode;
  /**
   * The date field each event ends on. Without it, events have no length and can't be resized.
   * @default none
   */
  end?: string;
  /**
   * Minutes an event lasts when created with one click on the time grid.
   * @default 30
   */
  defaultDuration?: number;
  /**
   * The starting height of one hour in week and day mode, in px (24–160; values outside are
   * clamped with a warning). Hours still grow to fill a tall screen, and each person can zoom from
   * here with ⇧⌘. and ⇧⌘, (⇧⌘0 resets), saved in their preferences.
   * @default 48
   */
  hourHeight?: number;
  /**
   * The modes people can switch between, in order.
   * @default ['month', 'week', 'day']
   */
  modes?: CalendarMode[];
  /**
   * Minutes create, move and resize snap to: a whole number that divides 60. Holding Alt (Option)
   * snaps to 5 and Shift to 60.
   * @default 15
   */
  snap?: number;
  /** The date field each event starts on. */
  start: string;
  type: 'calendar';
  /**
   * Working hours in the viewer's time zone, as hours of the day (`17.5` is 5:30 PM). Week and day
   * shade the hours outside them and open at their start when today isn't shown.
   * @default none: nothing is shaded and the grid opens at 8 AM
   */
  workHours?: {
    /** The hour work ends, from 0 to 24, such as `17.5` for 5:30 PM. */
    end: number;
    /** The hour work starts, from 0 to 24, such as `9`. */
    start: number;
  };
};

/**
 * A timeline zoom level: `day` shows 3 weeks by day, `week` 8 weeks, `month` 6 months and
 * `quarter` 12 months.
 */
export type TimelineMode = 'day' | 'month' | 'quarter' | 'week';

/**
 * Records as bars from a start date to an end date, in bands. The minimal config is
 * `{ type: 'timeline', start: 'startDate', end: 'dueDate' }`; labels, chips, the today line and
 * weekend shading need no options.
 */
export type TimelineView = ViewConfig & {
  /**
   * Band values folded to a strip for a user who hasn't chosen. Their own choice then wins until
   * "Reset to default". Same key as the board's.
   * @default none
   * @example ['done']
   */
  collapsed?: string[];
  /**
   * A select or radio field whose option colors tint each bar. Same key as the board and calendar.
   * @default no tint
   */
  color?: string;
  /** Components that fill the view's slots or replace its parts. */
  components?: ViewComponents &
    LoadingComponents & {
      /** Below the timeline. */
      afterTimeline?: FrogBotComponent[];
      /** Above the timeline. */
      beforeTimeline?: FrogBotComponent[];
      /** Replaces each bar's body. It receives the document as `row`. */
      Bar?: FrogBotComponent;
    };
  /**
   * The zoom level a user who hasn't chosen opens on: one of `modes`, or `'auto'` to fit the next
   * five upcoming records (week, month or quarter, never day) with about 200px before them. The
   * Fit button returns to the fit. Same key as the calendar's.
   * @default 'auto'
   */
  defaultMode?: 'auto' | TimelineMode;
  /**
   * The date field each bar ends on. Without it, every bar is one day long.
   * @default none
   */
  end?: string;
  /**
   * The field the timeline splits into bands, as on a board. A select or radio field's bands
   * follow its option order; reorder the options to reorder the bands.
   * @default one band
   */
  groupBy?: string;
  /**
   * The zoom levels people can switch between, in button order: `day` shows 3 weeks, `week` 8
   * weeks, `month` 6 months and `quarter` 12 months. Same key as the calendar's.
   * @default ['day', 'week', 'month']
   */
  modes?: TimelineMode[];
  /** The date field each bar starts on. */
  start: string;
  type: 'timeline';
};

export type CustomView = ViewConfig & {
  /** The component that renders the view. */
  component: FrogBotComponent;
  /** Components that fill the view's slots or replace its parts. */
  components?: ViewComponents;
  /**
   * `false` renders the component as the whole page, without the shared header, tabs and
   * controls. It must then be the collection's only view.
   * @default true
   */
  shell?: boolean;
  type: 'custom';
};

export type CollectionView =
  BoardView | CalendarView | CustomView | GalleryView | ListView | TimelineView;

export type CollectionViewMetadata = Omit<
  CollectionView,
  'access' | 'component' | 'components' | 'filter' | 'icon'
> & {
  label: string;
  path: string;
  slug: string;
};

export type InitPageResult = Omit<Payload.InitPageResult, 'globalConfig' | 'req'> & {
  req: FrogBotRequest;
};

export type AdminViewServerPropsOnly = Omit<
  Payload.AdminViewServerPropsOnly,
  'globalConfig' | 'initPageResult' | 'payload'
> & {
  readonly initPageResult: InitPageResult;
};

export type AdminViewServerProps = Payload.AdminViewClientProps & AdminViewServerPropsOnly;

export type DocumentViewServerPropsOnly = Omit<
  Payload.DocumentViewServerPropsOnly,
  'initPageResult' | 'payload'
> & {
  initPageResult: InitPageResult;
};

export type DocumentViewServerProps = Payload.DocumentViewClientProps & DocumentViewServerPropsOnly;

export type DocumentTabServerPropsOnly = Omit<
  Payload.DocumentTabServerPropsOnly,
  'globalConfig' | 'payload' | 'req'
> & {
  readonly req: FrogBotRequest;
};

export type DocumentTabServerProps = Payload.DocumentTabClientProps & DocumentTabServerPropsOnly;

export type DocumentTabCondition = (
  args: Omit<Parameters<Payload.DocumentTabCondition>[0], 'globalConfig' | 'req'> & {
    req: FrogBotRequest;
  },
) => boolean;

export type DocumentTabConfig = Omit<Payload.DocumentTabConfig, 'condition'> & {
  readonly condition?: DocumentTabCondition;
};

export type RootComponentServerProps = WithoutPayload<Payload.ServerProps> & {
  readonly req?: FrogBotRequest;
};

export type ListViewServerPropsOnly = WithoutPayload<Payload.ListViewServerPropsOnly>;

export type ListViewServerProps = Payload.ListViewClientProps & ListViewServerPropsOnly;

export type BeforeListServerPropsOnly = WithoutPayload<Payload.BeforeListServerPropsOnly>;

export type BeforeListServerProps = Payload.BeforeListClientProps & BeforeListServerPropsOnly;

export type BeforeListTableServerPropsOnly = WithoutPayload<Payload.BeforeListTableServerPropsOnly>;

export type BeforeListTableServerProps = Payload.BeforeListTableClientProps &
  BeforeListTableServerPropsOnly;

export type AfterListServerPropsOnly = WithoutPayload<Payload.AfterListServerPropsOnly>;

export type AfterListServerProps = Payload.AfterListClientProps & AfterListServerPropsOnly;

export type AfterListTableServerPropsOnly = WithoutPayload<Payload.AfterListTableServerPropsOnly>;

export type AfterListTableServerProps = Payload.AfterListTableClientProps &
  AfterListTableServerPropsOnly;

export type BeforeDocumentControlsServerPropsOnly =
  WithoutPayloadOrGlobal<Payload.BeforeDocumentControlsServerPropsOnly>;

export type BeforeDocumentControlsServerProps = Payload.BeforeDocumentControlsClientProps &
  BeforeDocumentControlsServerPropsOnly;

export type ViewDescriptionServerPropsOnly =
  WithoutPayloadOrGlobal<Payload.ViewDescriptionServerPropsOnly>;

export type ViewDescriptionServerProps = Payload.ViewDescriptionClientProps &
  ViewDescriptionServerPropsOnly;

export type EditMenuItemsServerPropsOnly = WithoutPayload<Payload.EditMenuItemsServerPropsOnly>;

export type EditMenuItemsServerProps = Payload.EditMenuItemsClientProps &
  EditMenuItemsServerPropsOnly;

export type PreviewButtonServerPropsOnly = WithoutPayload<Payload.PreviewButtonServerPropsOnly>;

export type PreviewButtonServerProps = Payload.PreviewButtonClientProps &
  PreviewButtonServerPropsOnly;

export type PublishButtonServerPropsOnly = WithoutPayload<Payload.PublishButtonServerPropsOnly>;

export type PublishButtonServerProps = Payload.PublishButtonClientProps &
  PublishButtonServerPropsOnly;

export type SaveButtonServerPropsOnly = WithoutPayload<Payload.SaveButtonServerPropsOnly>;

export type SaveButtonServerProps = Payload.SaveButtonClientProps & SaveButtonServerPropsOnly;

export type SaveDraftButtonServerPropsOnly = WithoutPayload<Payload.SaveDraftButtonServerPropsOnly>;

export type SaveDraftButtonServerProps = Payload.SaveDraftButtonClientProps &
  SaveDraftButtonServerPropsOnly;

export type UnpublishButtonServerPropsOnly = WithoutPayload<Payload.UnpublishButtonServerPropsOnly>;

export type UnpublishButtonServerProps = Payload.UnpublishButtonClientProps &
  UnpublishButtonServerPropsOnly;

export type DefaultCellComponentProps<
  TField extends ClientField = ClientField,
  TCellData = undefined,
> = Payload.DefaultCellComponentProps<TField, TCellData>;

export type DefaultServerCellComponentProps<
  TField extends ClientField = ClientField,
  TCellData = Payload.Document,
> = Omit<Payload.DefaultServerCellComponentProps<TField, TCellData>, 'payload'>;

export type WidgetWidth = Payload.WidgetWidth;

type TypedWidget = FrogBotTypes['widgets'];

type WidgetSlug = Extract<keyof TypedWidget, string>;

type DataFromWidgetSlug<TSlug extends WidgetSlug> = TypedWidget[TSlug] extends {
  data?: infer TData;
}
  ? TData
  : TypedWidget[TSlug];

export type WidgetInstance<TSlug extends WidgetSlug = WidgetSlug> = TSlug extends WidgetSlug
  ? {
      data?: DataFromWidgetSlug<TSlug> extends Record<string, unknown>
        ? DataFromWidgetSlug<TSlug>
        : Record<string, unknown>;
      widgetSlug: TSlug;
      width: [
        Extract<
          TypedWidget[TSlug] extends { width: infer TWidth } ? TWidth : WidgetWidth,
          WidgetWidth
        >,
      ] extends [never]
        ? WidgetWidth
        : Extract<
            TypedWidget[TSlug] extends { width: infer TWidth } ? TWidth : WidgetWidth,
            WidgetWidth
          >;
    }
  : never;

export type Widget = {
  Component: FrogBotComponent;
  fields?: Field[];
  label?: Payload.Widget['label'];
  maxWidth?: WidgetWidth;
  minWidth?: WidgetWidth;
  slug: string;
};

export type DashboardConfig = {
  defaultLayout?:
    | ((args: { req: FrogBotRequest }) => Array<WidgetInstance> | Promise<Array<WidgetInstance>>)
    | Array<WidgetInstance>;
  widgets: Array<Widget>;
};

type WidgetDataFromWidget<TWidget> = TWidget extends { data?: infer TData } ? TData : never;

type WidgetSlugFromWidget<TWidget extends { data?: unknown }> = {
  [TSlug in WidgetSlug]: TypedWidget[TSlug] extends TWidget ? TSlug : never;
}[WidgetSlug];

export type WidgetServerProps<TWidget extends { data?: unknown } | never = never> = {
  widgetData?: [TWidget] extends [never]
    ? Record<string, unknown>
    : WidgetDataFromWidget<Exclude<TWidget, never>> extends Record<string, unknown>
      ? WidgetDataFromWidget<Exclude<TWidget, never>>
      : Record<string, unknown>;
  widgetSlug: [TWidget] extends [never]
    ? string
    : [WidgetSlugFromWidget<{ data?: unknown } & Exclude<TWidget, never>>] extends [never]
      ? string
      : WidgetSlugFromWidget<{ data?: unknown } & Exclude<TWidget, never>>;
} & Omit<Payload.WidgetServerProps<TWidget>, 'req' | 'widgetData' | 'widgetSlug'> & {
    req: FrogBotRequest;
  };

export type {
  AdminViewClientProps,
  AfterListClientProps,
  AfterListTableClientProps,
  BeforeDocumentControlsClientProps,
  BeforeListClientProps,
  BeforeListTableClientProps,
  DocumentSubViewTypes,
  DocumentTabClientProps,
  DocumentViewClientProps,
  EditMenuItemsClientProps,
  EditViewProps,
  ListViewClientProps,
  ListViewSlots,
  ListViewSlotSharedClientProps,
  PreviewButtonClientProps,
  PublishButtonClientProps,
  RenderDocumentVersionsProperties,
  SaveButtonClientProps,
  SaveDraftButtonClientProps,
  UnpublishButtonClientProps,
  ViewDescriptionClientProps,
  ViewTypes,
} from 'payload';
