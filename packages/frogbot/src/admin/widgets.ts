import type * as Payload from 'payload';
import type { WidgetWidth } from 'payload';

import type { Field } from '../fields/config/types.js';
import type { FrogBotTypes } from '../types/generated.js';
import type { FrogBotRequest } from '../types/request.js';
import type { FrogBotComponent } from './types.js';

export type { WidgetWidth };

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
