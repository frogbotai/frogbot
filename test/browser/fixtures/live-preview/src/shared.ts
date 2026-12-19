export const pagesSlug = 'pages';
export const pageTitleId = 'page-title';
export const serverURL = `http://localhost:${Number(process.env.FROGBOT_TEST_PORT_OFFSET ?? 0) + 3114}`;
export const memosSlug = 'memos';
export const notesSlug = 'notes';
export const reviewsSlug = 'reviews';
/** The chat model's stub, which the agent-opens-preview spec scripts. */
export const modelPort = Number(process.env.FROGBOT_TEST_PORT_OFFSET ?? 0) + 3158;
