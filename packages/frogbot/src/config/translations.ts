import type { FrogBotConfig } from './types.js';

const FROGBOT_TRANSLATIONS = {
  back: 'Back',
  calendarMode: 'Mode',
  calendarNewRecord: 'New {{label}}',
  calendarNext: 'Next',
  calendarPrevious: 'Previous',
  calendarThreeDays: '3 days',
  calendarToday: 'Today',
  calendarZoneChanged: 'Times now shown in {{zone}}',
  chatDetail: 'Chat detail',
  chatDetailDescription:
    'How much of the assistant’s work your chats show. Normal folds each run of steps into one line you can open; Focus shows only the answers.',
  chatDetail_default: 'Agent default',
  chatDetail_focus: 'Focus',
  chatDetail_normal: 'Normal',
  chatDetail_verbose: 'Verbose',
  clearSelection: 'Clear selection',
  commandPaletteResultsIn: 'Results in {{label}}',
  confirmDeletePermanently: 'Delete permanently',
  continueWith: 'Continue with {{label}}',
  deletePermanentlyCount:
    'You are about to permanently delete {{count}} {{label}}. This can’t be undone.',
  escClearsSelection: 'Esc clears the selection',
  fitToTasks: 'Fit to tasks',
  moreActions: 'More actions',
  moveToTrash: 'Move to trash',
  or: 'or',
  panelAssignToMe: 'Assign to me',
  panelFewerFields: 'Show fewer fields',
  panelMoreField: 'Show 1 more field',
  panelMoreFields: 'Show {{count}} more fields',
  panelPersonYou: '(you)',
  selectionCount: '{{count}} selected',
  signInAccessDenied: "Your account isn't allowed to use this app. Ask an admin.",
  signInSignUpClosed: "This app doesn't let new people sign up. Ask an admin to add you.",
  signInUnverifiedEmail: 'Verify your email with the provider, then try again.',
  signInExpired: 'That sign-in took too long. Try again.',
  signInFailed: 'Sign-in failed. Try again, or ask an admin.',
  toastAdded: '{{object}} added',
  toastAddedMany: '{{count}} {{objects}} added',
  toastChanged: '{{field}} changed to {{value}}',
  toastChangedMany: '{{count}} {{objects}} changed',
  toastChecked: '{{field}} checked',
  toastCleared: '{{field}} cleared',
  toastCompleted: '{{object}} completed',
  toastCompletedMany: '{{count}} {{objects}} completed',
  toastConflict: 'This {{object}} changed elsewhere. Reload',
  toastCouldNotAdd: "Couldn't add {{object}}",
  toastCouldNotCopy: "Couldn't copy the link",
  toastCouldNotSave: "Couldn't save {{object}}",
  toastCouldNotSwitchAgent: "Couldn't switch the agent",
  toastCouldNotUndoMany: "Couldn't undo {{count}} changes",
  toastCouldNotUndoOne: "Couldn't undo 1 change",
  toastCouldNotUpload: "Couldn't upload the file",
  toastDeleted: '{{object}} deleted',
  toastDeletedMany: '{{count}} {{objects}} deleted',
  toastTrashedMany: '{{count}} {{objects}} moved to the trash',
  toastDuplicated: '{{object}} duplicated',
  toastFieldChanged: '{{field}} changed',
  toastLinkCopied: 'Link copied',
  toastMoved: 'Moved {{title}} to {{target}}',
  toastMovedMany: '{{count}} {{objects}} moved',
  toastNoAccess: "You don't have access to change this {{object}}",
  toastOffline: "You're offline",
  toastRecord: 'record',
  toastResized: 'Resized {{title}} to {{target}}',
  toastResizedMany: '{{count}} {{objects}} resized',
  toastRetry: 'Retry',
  toastScheduled: 'Scheduled {{title}} for {{target}}',
  toastScheduledMany: '{{count}} {{objects}} scheduled',
  toastUndo: 'Undo',
  toastUndoConflict: "Can't undo, the record changed",
  toastUnchecked: '{{field}} unchecked',
  toastUndoing: 'Undoing…',
  toastUnreachable: "Couldn't reach the server",
  clearFilters: 'Clear filters',
  clearGrouping: 'Clear grouping',
  clearSort: 'Clear sort',
  display: 'Display',
  group: 'Group',
  openSearch: 'Search',
  rowHeight: 'Row height',
  view: 'View',
  viewOptions: 'View options',
};

const permanentDelete =
  "You are about to permanently delete {{count}} {{label}}. This can't be undone.";

const permanentDeleteCount = {
  aboutToDeleteCount_many: permanentDelete,
  aboutToDeleteCount_one: permanentDelete,
  aboutToDeleteCount_other: permanentDelete,
};

const MODE_LABELS: Record<
  string,
  readonly [day: string, week: string, month: string, quarter: string]
> = {
  en: ['Day', 'Week', 'Month', 'Quarter'],
  ar: ['يوم', 'الأسبوع', 'الشهر', 'ربع السنة'],
  az: ['Gün', 'Həftə', 'Ay', 'Rüb'],
  bg: ['Ден', 'Седмица', 'Месец', 'Тримесечие'],
  'bn-BD': ['দিন', 'সপ্তাহ', 'মাস', 'ত্রৈমাসিক'],
  'bn-IN': ['দিন', 'সপ্তাহ', 'মাস', 'ত্রৈমাসিক'],
  ca: ['Dia', 'Setmana', 'Mes', 'Trimestre'],
  cs: ['Den', 'Týden', 'Měsíc', 'Čtvrtletí'],
  da: ['Dag', 'Uge', 'Måned', 'Kvartal'],
  de: ['Tag', 'Woche', 'Monat', 'Quartal'],
  es: ['Día', 'Semana', 'Mes', 'Trimestre'],
  et: ['Päev', 'Nädal', 'Kuu', 'Kvartal'],
  fa: ['روز', 'هفته', 'ماه', 'سه‌ماهه'],
  fr: ['Jour', 'Semaine', 'Mois', 'Trimestre'],
  he: ['יום', 'שבוע', 'חודש', 'רבעון'],
  hr: ['Dan', 'Tjedan', 'Mjesec', 'Kvartal'],
  hu: ['Nap', 'Hét', 'Hónap', 'Negyedév'],
  hy: ['Օր', 'Շաբաթ', 'Ամիս', 'Եռամսյակ'],
  id: ['Hari', 'Minggu', 'Bulan', 'Kuartal'],
  is: ['Dagur', 'Vika', 'Mánuður', 'Ársfjórðungur'],
  it: ['Giorno', 'Settimana', 'Mese', 'Trimestre'],
  ja: ['日', '週', '月', '四半期'],
  ko: ['일', '주', '월', '분기'],
  lt: ['Diena', 'Savaitė', 'Mėnuo', 'Ketvirtis'],
  lv: ['Diena', 'Nedēļa', 'Mēnesis', 'Ceturksnis'],
  my: ['ရက်', 'ပတ်', 'လ', 'သုံးလပတ်'],
  nb: ['Dag', 'Uke', 'Måned', 'Kvartal'],
  nl: ['Dag', 'Week', 'Maand', 'Kwartaal'],
  pl: ['Dzień', 'Tydzień', 'Miesiąc', 'Kwartał'],
  pt: ['Dia', 'Semana', 'Mês', 'Trimestre'],
  ro: ['Zi', 'Săptămână', 'Lună', 'Trimestru'],
  rs: ['Дан', 'Недеља', 'Месец', 'Квартал'],
  'rs-latin': ['Dan', 'Nedelja', 'Mesec', 'Kvartal'],
  ru: ['День', 'Неделя', 'Месяц', 'Квартал'],
  sk: ['Deň', 'Týždeň', 'Mesiac', 'Štvrťrok'],
  sl: ['Dan', 'Teden', 'Mesec', 'Četrtletje'],
  sv: ['Dag', 'Vecka', 'Månad', 'Kvartal'],
  ta: ['நாள்', 'வாரம்', 'மாதம்', 'காலாண்டு'],
  th: ['วัน', 'สัปดาห์', 'เดือน', 'ไตรมาส'],
  tr: ['Gün', 'Hafta', 'Ay', 'Çeyrek'],
  uk: ['День', 'Тиждень', 'Місяць', 'Квартал'],
  vi: ['Ngày', 'Tuần', 'Tháng', 'Quý'],
  zh: ['日', '周', '月', '季度'],
  'zh-TW': ['日', '週', '月', '季度'],
};

function frogbotTranslations(
  language: string,
  own: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const [modeDay, modeWeek, modeMonth, modeQuarter] = MODE_LABELS[language] ?? MODE_LABELS.en;

  return { ...FROGBOT_TRANSLATIONS, modeDay, modeMonth, modeQuarter, modeWeek, ...own };
}

/** Every language the app names, plus English, with FrogBot's strings under the app's own. */
export function buildTranslations(i18n: FrogBotConfig['i18n']) {
  const appTranslations = i18n?.translations as
    Record<string, Record<string, Record<string, unknown>> | undefined> | undefined;

  const languages = new Set([
    'en',
    ...Object.keys(i18n?.supportedLanguages ?? {}),
    ...Object.keys(appTranslations ?? {}),
  ]);

  return Object.fromEntries(
    [...languages].map((language) => {
      const own = appTranslations?.[language];

      return [
        language,
        {
          ...own,
          frogbot: frogbotTranslations(language, own?.frogbot),
          ...(language === 'en'
            ? {
                general: {
                  ...(Object.keys(own?.general ?? {}).some((key) =>
                    key.startsWith('aboutToDeleteCount'),
                  )
                    ? {}
                    : permanentDeleteCount),
                  payloadSettings: 'FrogBot Settings',
                  ...own?.general,
                },
                upload: { pasteURL: 'Paste link', ...own?.upload },
              }
            : {}),
        },
      ];
    }),
  );
}
