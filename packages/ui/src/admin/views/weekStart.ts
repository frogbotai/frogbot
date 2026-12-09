import type { PayloadRequest } from 'payload';

import { type WeekDay, weekStartFor } from '../../calendar/core/locale.js';
import { readDateSettings } from '../fields/formatRecordDate.js';

/** The week start a calendar or timeline renders and fetches with: `admin.weekStartsOn`, else the admin language's. */
export function resolveWeekStart(req: PayloadRequest): WeekDay {
  return weekStartFor(req.i18n.language, {
    configured: readDateSettings(req.payload.config.admin).weekStartsOn,
    dateFNS: req.i18n.dateFNS,
  });
}
