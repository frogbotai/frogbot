import type { DashboardConfig } from 'frogbot';

import { homeSections } from './sections';

type Layout = Extract<
  NonNullable<DashboardConfig['defaultLayout']>,
  (...args: never[]) => unknown
>;

/** The widgets this template adds to the built-in ones. */
export const homeWidgets: DashboardConfig['widgets'] = [
  {
    slug: 'numbers',
    Component: '/components/home/StatsWidget#StatsWidget',
    label: 'Numbers',
    minWidth: 'medium',
  },
  {
    slug: 'projects',
    Component: '/components/home/ProjectsWidget#ProjectsWidget',
    label: 'Projects',
    minWidth: 'small',
  },
];

/** Home until a person arranges their own. See `homeSections` for what each person gets. */
export const homeLayout: Layout = ({ req }) => homeSections(req.user);
