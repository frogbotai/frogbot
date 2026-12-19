import { createTask } from './createTask';
import { draftInvoice } from './draftInvoice';
import { logTime } from './logTime';
import { myWeek } from './myWeek';
import { projectSummary } from './projectSummary';

/** The assistant's own tools. Each runs with the person's access. */
export const studioTools = [
  myWeek,
  projectSummary,
  createTask,
  logTime,
  draftInvoice,
];
