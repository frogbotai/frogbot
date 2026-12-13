import {
  createRecord,
  deleteRecords,
  findRecords,
  getRecord,
  recordTools,
  updateRecords,
} from 'frogbot/tools';

recordTools({ collections: ['sdk-pages', 'sdk-media'] });
recordTools({ collections: ['sdk-pages'], approval: false });

// @ts-expect-error `collections` takes the app's collection slugs only.
recordTools({ collections: ['sdk-pagez'] });

// @ts-expect-error `collections` is required.
recordTools({});

// @ts-expect-error `approval` is false, 'ask', 'required' or a function.
recordTools({ collections: ['sdk-pages'], approval: 'always' });

findRecords({ collections: ['sdk-pages'] });
getRecord({ collections: ['sdk-pages'], approval: 'ask' });
createRecord({ collections: ['sdk-media'] });

updateRecords({
  collections: ['sdk-pages'],
  approval: ({ tool }) => (tool.slug === 'update_records' ? 'required' : false),
});

deleteRecords({ collections: ['sdk-pages'], approval: 'required' });

// @ts-expect-error each tool checks its collection slugs too.
findRecords({ collections: ['posts'] });

// @ts-expect-error each tool checks its collection slugs too.
deleteRecords({ collections: ['sdk-pages', 'nope'] });

// @ts-expect-error there is no `readOnly` option: list only the tools the agent should have.
updateRecords({ collections: ['sdk-pages'], readOnly: true });
