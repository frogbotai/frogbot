import { buildIndexName, type DrizzleAdapter } from '@payloadcms/drizzle';
import type { BasePostgresAdapter } from '@payloadcms/drizzle/postgres';
import { type ExtraConfigColumn, index as pgIndex, type PgIndexOpClass } from 'drizzle-orm/pg-core';
import toSnakeCase from 'to-snake-case';

import { assertPostgresAdapter } from '../../../database/guards.js';
import type { BuildSearchSchema } from '../../../database/types.js';
import type { SearchIndexDescriptor, SearchMetric } from '../../types.js';
import { resolveSearchColumn, type SearchColumn } from '../resolveSearchColumn.js';
import { createVectorExtension } from './createVectorExtension.js';
import {
  type DocumentColumn,
  getDocumentColumnName,
  getDocumentExpression,
  setDocumentColumns,
} from './documentColumns.js';
import { installDocumentColumns } from './installDocumentColumns.js';

export const maxHNSWDimensions = 2000;

const operatorClasses: Record<SearchMetric, PgIndexOpClass> = {
  cosine: 'vector_cosine_ops',
  dotProduct: 'vector_ip_ops',
  euclidean: 'vector_l2_ops',
};

type VectorIndexPlan = {
  key: string;
  name: string;
  operatorClass: PgIndexOpClass;
  tableName: string;
};

function resolveColumn({
  adapter,
  collection,
  index,
  path,
  versions,
}: {
  adapter: DrizzleAdapter;
  collection: string;
  index: SearchIndexDescriptor;
  path: string;
  versions: boolean;
}): SearchColumn {
  const column = resolveSearchColumn({ adapter, collection, path, versions });

  if (!column) {
    throw new Error(
      `[frogbot] Search index '${index.name}' in collection '${collection}': field '${path}' has no database column.`,
    );
  }

  return column;
}

export const buildSchema: BuildSearchSchema = ({ collections, db }) => {
  const adapter = assertPostgresAdapter(db, 'Search');
  const plans = new Map<string, VectorIndexPlan>();
  const documents = new Map<string, DocumentColumn>();

  adapter.beforeSchemaInit.push(({ schema }) => {
    for (const { slug, search } of collections) {
      const versioned = adapter.payload.collections[slug]?.config.versions;

      for (const index of Object.values(search)) {
        for (const versions of versioned ? [false, true] : [false]) {
          const searchable = !versions || Boolean(versioned && versioned.drafts);

          if (index.vector) {
            const { approximate, dimensions, metric, path } = index.vector;
            const { key, tableName } = resolveColumn({
              adapter,
              collection: slug,
              index,
              path,
              versions,
            });

            const { name, notNull } = adapter.rawTables[tableName].columns[key];

            adapter.rawTables[tableName].columns[key] = {
              name,
              notNull,
              type: 'vector',
              dimensions,
            };

            const operatorClass = operatorClasses[metric];
            const id = `hnsw:${tableName}:${key}:${operatorClass}`;

            if (searchable && approximate && dimensions <= maxHNSWDimensions && !plans.has(id)) {
              plans.set(id, {
                key,
                name: buildIndexName({
                  adapter,
                  name: `${tableName}_${name}_${toSnakeCase(metric)}`,
                }),
                operatorClass,
                tableName,
              });
            }
          }

          if (index.lexical && searchable) {
            const columns = index.lexical.fields.map(({ path }) =>
              resolveColumn({ adapter, collection: slug, index, path, versions }),
            );

            const [{ tableName }] = columns;

            if (!columns.every((column) => column.tableName === tableName)) continue;

            const sources = columns.map(
              ({ key }) => adapter.rawTables[tableName].columns[key].name,
            );

            const expression = getDocumentExpression({ language: index.lexical.language, sources });

            const id = `${tableName}:${expression}`;

            if (documents.has(id)) continue;

            documents.set(id, {
              column: getDocumentColumnName(expression),
              expression,
              index: buildIndexName({
                adapter,
                name: `${tableName}_${toSnakeCase(index.name)}_search`,
              }),
              sources,
              table: tableName,
            });
          }
        }
      }
    }

    setDocumentColumns(adapter, [...documents.values()]);

    return schema;
  });

  adapter.afterSchemaInit.push(({ extendTable, schema }) => {
    for (const plan of plans.values()) {
      extendTable({
        table: schema.tables[plan.tableName],
        extraConfig: (columns: Record<string, ExtraConfigColumn>) => ({
          [plan.name]: pgIndex(plan.name).using('hnsw', columns[plan.key].op(plan.operatorClass)),
        }),
      });
    }

    return schema;
  });

  installDocumentColumns(adapter);

  const vectorIndex = collections
    .flatMap(({ slug, search }) =>
      Object.values(search).map((index) => ({ collection: slug, index })),
    )
    .find(({ index }) => index.vector);

  if (!vectorIndex) return;

  const createExtensions = adapter.createExtensions;

  adapter.createExtensions = async function (this: BasePostgresAdapter) {
    await createVectorExtension({
      adapter,
      collection: vectorIndex.collection,
      index: vectorIndex.index.name,
    });

    await createExtensions.call(this);
  };
};
