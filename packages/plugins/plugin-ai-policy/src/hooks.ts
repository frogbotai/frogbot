import {
  type AIAfterOperationHook,
  type AIBeforeOperationHook,
  calculateUsageCostUSD,
  type FrogBotRequest,
} from 'frogbot';
import { relationID } from 'frogbot/internal';

import {
  addSpend,
  currentPeriod,
  holdSpend,
  type Period,
  readSpend,
  spendOf,
  type SpendSubject,
} from './counters.js';
import {
  assertBudget,
  assertKeyBudget,
  type PolicyKey,
  policyKey,
  policyUser,
  readPolicy,
} from './policy.js';

async function keyLineage(
  req: FrogBotRequest,
  keysCollection: string,
  key: PolicyKey,
): Promise<PolicyKey[]> {
  const lineage = [key];
  const seen = new Set([key.id]);

  for (let parent = relationID(key.mintedBy); parent !== null && !seen.has(parent);) {
    seen.add(parent);

    const doc = (await req.frogbot
      .findByID({
        collection: keysCollection,
        id: parent,
        depth: 0,
        overrideAccess: true,
        req,
        select: { name: true, mintedBy: true, monthlyBudget: true },
      })
      .catch(() => undefined)) as PolicyKey | undefined;

    if (!doc) break;

    lineage.push(doc);
    parent = relationID(doc.mintedBy);
  }

  return lineage;
}

type PolicyHooksOptions = {
  authCollection: string;
  keysCollection?: string;
  period?: Period;
};

export function createPolicyHooks({
  authCollection,
  keysCollection,
  period = currentPeriod,
}: PolicyHooksOptions): {
  beforeOperation: AIBeforeOperationHook;
  afterOperation: AIAfterOperationHook;
} {
  const options = { authCollection, keysCollection, period };

  return {
    beforeOperation: async ({ req }) => {
      const user = policyUser(req?.user, authCollection);

      if (!req || user?.id === undefined) return;

      const key = keysCollection ? policyKey(user) : undefined;
      const lineage = key && keysCollection ? await keyLineage(req, keysCollection, key) : [];
      const subjects: SpendSubject[] = [
        { collection: authCollection, id: user.id },
        ...lineage.map(({ id }) => ({ collection: keysCollection as string, id })),
      ];

      const spend = await readSpend(req, subjects, period);

      assertBudget({ ...readPolicy(user), spendThisPeriodUSD: spendOf(spend, subjects[0]) });

      lineage.forEach((each, index) =>
        assertKeyBudget({ ...each, spendThisPeriodUSD: spendOf(spend, subjects[index + 1]) }),
      );
    },
    afterOperation: async ({ req, model, usage }) => {
      const user = policyUser(req?.user, authCollection);

      if (!req || user?.id === undefined || !usage) return;

      const cost = calculateUsageCostUSD({
        model,
        providers: req.frogbot.config.ai?.providers,
        usage,
      });

      if (!Number.isFinite(cost) || cost <= 0) return;

      const key = keysCollection ? policyKey(user) : undefined;
      const lineage = key && keysCollection ? await keyLineage(req, keysCollection, key) : [];
      const subjects: SpendSubject[] = [
        { collection: authCollection, id: user.id },
        ...lineage.map(({ id }) => ({ collection: keysCollection as string, id })),
      ];

      const settle = holdSpend(req, subjects, cost);

      const record = async () => {
        for (const subject of subjects) {
          await addSpend(req, subject, cost, options)
            .catch((err: unknown) => {
              req.frogbot.logger.error(
                { err, model, collection: subject.collection },
                '[plugin-ai-policy] Failed to record spend',
              );
            })
            .finally(() => settle(subject));
        }
      };

      if (req.transactionID) void record();
      else await record();
    },
  };
}
