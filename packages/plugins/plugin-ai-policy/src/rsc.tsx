import type { FrogBotRequest } from 'frogbot';

import { KeyLimitsFields } from './client/KeyLimitsFields.js';
import {
  budgetDescription,
  loadOwner,
  modelsDescription,
  type OwnerDocument,
  ownerTitle,
} from './keys.js';
import { readPolicy } from './policy.js';

type DescriptionProps = {
  authCollection: string;
  data?: unknown;
  req?: FrogBotRequest;
  titleField?: string;
};

async function ownerOf({ authCollection, data, req, titleField }: DescriptionProps) {
  const owner = req?.frogbot ? await loadOwner(req, authCollection, data) : undefined;

  return { owner, title: owner ? ownerTitle(owner, titleField) : 'the owner' };
}

function Description({ path, text }: { path: string; text: string }) {
  return <div className={`field-description field-description-${path}`}>{text}</div>;
}

/** The key's model list description, naming its owner. */
export async function KeyModelsDescription(props: DescriptionProps) {
  const { title } = await ownerOf(props);

  return <Description path="models" text={modelsDescription(title)} />;
}

/** The key's monthly cap description: the owner's budget, or no cap. */
export async function KeyBudgetDescription(props: DescriptionProps) {
  const { owner, title } = await ownerOf(props);
  const budget = owner ? readPolicy(owner).monthlyBudgetUSD : undefined;

  return <Description path="monthlyBudget" text={budgetDescription(title, budget)} />;
}

/** The API key create dialog's limit fields, offering the signed-in owner's models and budget. */
export function KeyLimitsCreateFields({
  models,
  titleField,
  user,
}: {
  models: string[];
  titleField?: string;
  user?: OwnerDocument | null;
}) {
  if (!user) return null;

  const policy = readPolicy(user);
  const owner = ownerTitle(user, titleField);

  return (
    <KeyLimitsFields
      budgetDescription={budgetDescription(owner, policy.monthlyBudgetUSD)}
      models={
        policy.models.length > 0 ? models.filter((model) => policy.models.includes(model)) : models
      }
      modelsDescription={modelsDescription(owner)}
    />
  );
}
