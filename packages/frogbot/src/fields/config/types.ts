import type { OptionColor } from '@frogbotai/protocol';
import type {
  ArrayField as PayloadArrayField,
  BaseValidateOptions as PayloadBaseValidateOptions,
  Block as PayloadBlock,
  BlocksField as PayloadBlocksField,
  CheckboxField as PayloadCheckboxField,
  CodeField as PayloadCodeField,
  CollapsibleField as PayloadCollapsibleField,
  DateField as PayloadDateField,
  Document as PayloadDocument,
  EmailField as PayloadEmailField,
  FieldBase as PayloadFieldBase,
  FieldHookArgs as PayloadFieldHookArgs,
  JoinField as PayloadJoinField,
  JSONField as PayloadJSONField,
  NamedGroupField as PayloadNamedGroupField,
  NamedTab as PayloadNamedTab,
  NumberField as PayloadNumberField,
  OptionLabel as PayloadOptionLabel,
  PointField as PayloadPointField,
  RadioField as PayloadRadioField,
  RelationshipField as PayloadRelationshipField,
  RichTextField as PayloadRichTextField,
  RowField as PayloadRowField,
  SelectField as PayloadSelectField,
  SlugField as PayloadSlugField,
  TabsField as PayloadTabsField,
  TextareaField as PayloadTextareaField,
  TextField as PayloadTextField,
  TypeWithID,
  UIField as PayloadUIField,
  UnnamedGroupField as PayloadUnnamedGroupField,
  UnnamedTab as PayloadUnnamedTab,
  UploadField as PayloadUploadField,
  ValueWithRelation as PayloadValueWithRelation,
} from 'payload';
import {
  optionIsObject as payloadOptionIsObject,
  optionIsValue as payloadOptionIsValue,
  optionsAreObjects as payloadOptionsAreObjects,
  valueIsValueWithRelation as payloadValueIsValueWithRelation,
} from 'payload/shared';

import type { FieldAccess } from '../../collections/config/types.js';
import type { FrogBotArgs, FrogBotRequest } from '../../types/request.js';

export interface FieldHookArgs<
  TData extends TypeWithID = PayloadDocument,
  TValue = PayloadDocument,
  TSiblingData = PayloadDocument,
> extends Omit<
  PayloadFieldHookArgs<TData, TValue, TSiblingData>,
  'req' | 'field' | 'siblingFields'
> {
  req: FrogBotRequest;
  field: FieldAffectingData;
  siblingFields?: (Field | TabAsField)[];
}

export type FieldHook<
  TData extends TypeWithID = PayloadDocument,
  TValue = PayloadDocument,
  TSiblingData = PayloadDocument,
> = (args: FieldHookArgs<TData, TValue, TSiblingData>) => Promise<TValue> | TValue;

export type ValidateOptions<
  TData = PayloadDocument,
  TSiblingData = PayloadDocument,
  TFieldConfig extends object = object,
  TValue = PayloadDocument,
> = FrogBotArgs<PayloadBaseValidateOptions<TData, TSiblingData, TValue>> & TFieldConfig;

export type Validate<
  TValue = PayloadDocument,
  TData = PayloadDocument,
  TSiblingData = PayloadDocument,
  TFieldConfig extends object = object,
> = (
  value: null | TValue | undefined,
  options: ValidateOptions<TData, TSiblingData, TFieldConfig, TValue>,
) => Promise<string | true> | string | true;

type FieldHookWithSiblingFields = (
  args: FieldHookArgs & { siblingFields: (Field | TabAsField)[] },
) => ReturnType<FieldHook>;

type FieldHooks = {
  hooks?: {
    [
      TPhase in Exclude<keyof NonNullable<PayloadFieldBase['hooks']>, 'afterChange'>
    ]?: FieldHookWithSiblingFields[];
  } & {
    afterChange?: FieldHook[];
  };
};

type FieldAccessConfig = {
  access?: {
    create?: FieldAccess;
    read?: FieldAccess;
    update?: FieldAccess;
  };
};

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

type RetypedKey = 'access' | 'defaultValue' | 'filterOptions' | 'hooks' | 'validate';

type SwapReqArg<F> = F extends (args: infer A) => infer R ? (args: FrogBotArgs<A>) => R : F;

type KeySlot<T, K extends PropertyKey, S> = K extends keyof T ? S : unknown;

type RequestSlots<T> = KeySlot<
  T,
  'defaultValue',
  { defaultValue?: SwapReqArg<T['defaultValue' & keyof T]> }
> &
  KeySlot<T, 'filterOptions', { filterOptions?: SwapReqArg<T['filterOptions' & keyof T]> }>;

type ValidatorFieldConfig<T> = Omit<T, RetypedKey> & RequestSlots<T>;

type RetypedMember<T, TField> = T extends unknown
  ? Omit<T, RetypedKey> &
      RequestSlots<T> &
      KeySlot<T, 'hooks', FieldHooks> &
      KeySlot<T, 'access', FieldAccessConfig> &
      KeySlot<
        T,
        'validate',
        {
          validate?: Validate<
            PayloadDocument,
            PayloadDocument,
            PayloadDocument,
            ValidatorFieldConfig<TField>
          >;
        }
      >
  : never;

type RetypedField<T> = RetypedMember<T, T>;

/** Where a field's `admin.description` shows. */
export type DescriptionAppearance = 'inline' | 'tooltip';

/** The `admin` key a field with a label and a description takes to choose where it shows. */
export type DescriptionAppearanceAdmin = {
  /**
   * Where the field's `admin.description` shows. `inline` (default) draws it under the input;
   * `tooltip` puts an info button after the label that shows it on hover, keyboard focus or tap.
   * Use `tooltip` for help text a person reads once,
   * and keep warnings inline, where nobody can miss them. A `Label` or `Description` component
   * you set on the field wins.
   */
  descriptionAppearance?: DescriptionAppearance;
};

type DescribedField<T> = T & { admin?: DescriptionAppearanceAdmin };

type LayoutIgnoredKey =
  | 'access'
  | 'defaultValue'
  | 'hooks'
  | 'index'
  | 'required'
  | 'jsonSchema'
  | 'saveToJWT'
  | 'unique'
  | 'validate';

interface FieldContainer {
  fields: Field[];
}

interface BlockList {
  blocks: (Block | string)[];
}

interface TabList {
  tabs: Tab[];
}

export type ArrayField = RetypedField<Omit<PayloadArrayField, 'fields'>> & FieldContainer;

export type BlocksField = RetypedField<Omit<PayloadBlocksField, 'blocks'>> & BlockList;

export type CheckboxField = DescribedField<RetypedField<PayloadCheckboxField>>;

export type CodeField = DescribedField<RetypedField<PayloadCodeField>>;

export type CollapsibleField = DistributiveOmit<
  PayloadCollapsibleField,
  'fields' | LayoutIgnoredKey
> &
  FieldContainer;

export type DateField = DescribedField<RetypedField<PayloadDateField>>;

export type EmailField = DescribedField<RetypedField<PayloadEmailField>>;

export type JoinField = RetypedField<PayloadJoinField>;

export type JSONSchemaTransform = NonNullable<PayloadFieldBase['jsonSchema']>[number];

export type JSONField = DescribedField<RetypedField<Omit<PayloadJSONField, 'jsonSchema'>>> & {
  /** The editor's schema, or transforms of the generated type, as on any other field. */
  jsonSchema?: PayloadJSONField['jsonSchema'] | JSONSchemaTransform[];
};

export type NumberField = DescribedField<RetypedField<PayloadNumberField>>;

export type PointField = RetypedField<PayloadPointField>;

export type RadioField = DescribedField<
  RetypedField<Omit<PayloadRadioField, 'options'> & { options: Option[] }>
>;

export type RelationshipField = DescribedField<RetypedField<PayloadRelationshipField>>;

export type RowField = Omit<PayloadRowField, 'fields' | LayoutIgnoredKey> & FieldContainer;

export type SelectField = DescribedField<
  RetypedField<DistributiveOmit<PayloadSelectField, 'options'> & { options: Option[] }>
>;

export type Slugify<T extends TypeWithID = PayloadDocument> = (
  args: FrogBotArgs<Parameters<NonNullable<PayloadSlugField['slugify']>>[0]> & { data: T },
) => ReturnType<NonNullable<PayloadSlugField['slugify']>>;

export type SlugField = RetypedField<Omit<PayloadSlugField, 'slugify'>> & { slugify?: Slugify };

export type TextareaField = DescribedField<RetypedField<PayloadTextareaField>>;

export type TextField = DescribedField<RetypedField<PayloadTextField>>;

export type UIField = RetypedField<PayloadUIField>;

export type UploadField = DescribedField<RetypedField<PayloadUploadField>> & {
  /**
   * How big the picture shows on the record. `small` (default) is a thumbnail beside the file
   * name; `large` shows it across the form, for fields where the picture is the point, such as a
   * product photo or a video thumbnail. Either way, clicking it opens it full size.
   */
  preview?: 'large' | 'small';
  /**
   * Whether list, board and gallery cells show the file's title beside its thumbnail. Set `false`
   * when another column already shows that text, such as a video thumbnail next to its title: the
   * cell then shows only the picture, and keeps the title as its accessible name. A file with no
   * picture still shows its title. Default `true`.
   */
  cellTitle?: boolean;
};

export type VectorField = Omit<
  RetypedField<Omit<PayloadJSONField, 'interfaceName' | 'jsonSchema' | 'type'>>,
  'validate'
> & {
  jsonSchema?: JSONSchemaTransform[];
  dimensions: number;
  type: 'vector';
  validate?: Validate<number[]>;
};

export type RichTextField<
  TValue extends object = PayloadDocument,
  TAdapterProps = PayloadDocument,
  TExtraProperties = object,
> = DescribedField<RetypedField<PayloadRichTextField<TValue, TAdapterProps, TExtraProperties>>>;

export type NamedGroupField = RetypedField<Omit<PayloadNamedGroupField, 'fields'>> & FieldContainer;

export type UnnamedGroupField = RetypedField<Omit<PayloadUnnamedGroupField, 'fields'>> &
  FieldContainer;

export type GroupField = NamedGroupField | UnnamedGroupField;

export type NamedTab = RetypedField<Omit<PayloadNamedTab, 'fields' | 'index' | 'unique'>> &
  FieldContainer;

type UnnamedTabConfig = Omit<PayloadUnnamedTab, 'fields' | 'hidden' | LayoutIgnoredKey> &
  FieldContainer;

export type UnnamedTab = UnnamedTabConfig & {
  [K in Exclude<keyof NamedTab, keyof UnnamedTabConfig>]?: never;
};

export type Tab = NamedTab | UnnamedTab;

export type TabAsField = Tab & { type: 'tab' };

export type TabsField = Omit<PayloadTabsField, 'label' | 'tabs' | LayoutIgnoredKey> & TabList;

export interface Block extends Omit<PayloadBlock, 'fields'> {
  fields: Field[];
}

export type Field =
  | ArrayField
  | BlocksField
  | CheckboxField
  | CodeField
  | CollapsibleField
  | DateField
  | EmailField
  | GroupField
  | JoinField
  | JSONField
  | NumberField
  | PointField
  | RadioField
  | RelationshipField
  | RichTextField
  | RowField
  | SelectField
  | SlugField
  | TabsField
  | TextareaField
  | TextField
  | UIField
  | UploadField
  | VectorField;

export const optionColors = [
  'gray',
  'blue',
  'green',
  'yellow',
  'red',
  'pink',
  'purple',
] as const satisfies readonly OptionColor[];

export type { OptionColor };

export type OptionObject = {
  color?: OptionColor;
  label: PayloadOptionLabel;
  value: string;
};

export type Option = OptionObject | string;

export type ValueWithRelation = PayloadValueWithRelation;

type FieldWithSubFields = ArrayField | CollapsibleField | GroupField | RowField;

type FieldWithMany = RelationshipField | SelectField | UploadField;

type FieldWithMaxDepth = JoinField | RelationshipField | UploadField;

type FieldAffectingData =
  Exclude<Extract<Field, { name: string }>, UIField> | (TabAsField & { name: string });

export function fieldHasSubFields<T extends Field | TabAsField>(
  field: T,
): field is T & FieldWithSubFields {
  return (
    field.type === 'group' ||
    field.type === 'array' ||
    field.type === 'row' ||
    field.type === 'collapsible'
  );
}

export function fieldIsArrayType<T extends Field>(field: T): field is T & ArrayField {
  return field.type === 'array';
}

export function fieldIsBlockType<T extends Field>(field: T): field is T & BlocksField {
  return field.type === 'blocks';
}

export function fieldIsGroupType<T extends Field>(field: T): field is T & GroupField {
  return field.type === 'group';
}

export function fieldSupportsMany<T extends Field>(field: T): field is T & FieldWithMany {
  return field.type === 'select' || field.type === 'relationship' || field.type === 'upload';
}

export function fieldHasMaxDepth<T extends Field>(
  field: T,
): field is T & FieldWithMaxDepth & { maxDepth: number } {
  return (
    (field.type === 'upload' || field.type === 'relationship' || field.type === 'join') &&
    typeof field.maxDepth === 'number'
  );
}

export function fieldIsPresentationalOnly<T extends Field | TabAsField>(
  field: T,
): field is T & UIField {
  return field.type === 'ui';
}

export function fieldIsSidebar<T extends Field | TabAsField>(
  field: T,
): field is T & { admin: { position: 'sidebar' } } {
  return field.admin?.position === 'sidebar';
}

export function fieldIsID<T extends Field>(field: T): field is T & { name: 'id' } {
  return 'name' in field && field.name === 'id';
}

export function fieldIsHiddenOrDisabled(field: Field | TabAsField): boolean {
  return Boolean(
    ('hidden' in field && field.hidden) ||
    (field.admin && 'disabled' in field.admin && field.admin.disabled),
  );
}

export function fieldAffectsData<T extends Field | TabAsField>(
  field: T,
): field is T & FieldAffectingData {
  return 'name' in field && !fieldIsPresentationalOnly(field);
}

export function tabHasName<T extends Tab>(tab: T): tab is T & NamedTab {
  return 'name' in tab;
}

export function groupHasName<T extends GroupField>(group: T): group is T & NamedGroupField {
  return 'name' in group;
}

export function fieldIsLocalized(field: Field | Tab): boolean {
  return 'localized' in field && Boolean(field.localized);
}

export function fieldShouldBeLocalized({
  field,
  parentIsLocalized,
}: {
  field: Field | Tab;
  parentIsLocalized: boolean;
}): boolean {
  return Boolean('localized' in field && field.localized && !parentIsLocalized);
}

export function fieldIsVirtual(field: Field | Tab): boolean {
  return 'virtual' in field && Boolean(field.virtual);
}

export function optionIsObject(option: Option): option is OptionObject {
  return payloadOptionIsObject(option);
}

export function optionsAreObjects(options: Option[]): options is OptionObject[] {
  return payloadOptionsAreObjects(options);
}

export function optionIsValue(option: Option): option is string {
  return payloadOptionIsValue(option);
}

export function valueIsValueWithRelation(value: unknown): value is ValueWithRelation {
  return payloadValueIsValueWithRelation(value);
}

/** A block as it is stored after sanitization: its fields, plus `flattenedFields`. */
export type FlattenedBlock = Block & {
  /** The block's data fields, with rows, collapsibles and unnamed tabs unwrapped. */
  flattenedFields: FlattenedField[];
};

/** A blocks field in `flattenedFields`. A string entry is the slug of a block in `config.blocks`. */
export type FlattenedBlocksField = Omit<BlocksField, 'blocks'> & {
  blocks: (FlattenedBlock | string)[];
};

/** A named group in `flattenedFields`, with its own fields flattened. */
export type FlattenedGroupField = NamedGroupField & { flattenedFields: FlattenedField[] };

/** An array in `flattenedFields`, with its row's fields flattened. */
export type FlattenedArrayField = ArrayField & { flattenedFields: FlattenedField[] };

/** A named tab in `flattenedFields`, as a `tab` field with its fields flattened. */
export type FlattenedTabAsField = NamedTab & { type: 'tab'; flattenedFields: FlattenedField[] };

/** A join in `flattenedFields`, with the relationship or upload field it joins on. */
export type FlattenedJoinField = JoinField & { targetField: RelationshipField | UploadField };

/**
 * A field as a collection stores it: `row`, `collapsible`, unnamed `group` and unnamed tab
 * fields are unwrapped into their parent, `ui` fields are left out, and fields that hold other
 * fields carry them, flattened the same way, in `flattenedFields`.
 */
export type FlattenedField =
  | CheckboxField
  | CodeField
  | DateField
  | EmailField
  | FlattenedArrayField
  | FlattenedBlocksField
  | FlattenedGroupField
  | FlattenedJoinField
  | FlattenedTabAsField
  | JSONField
  | NumberField
  | PointField
  | RadioField
  | RelationshipField
  | RichTextField
  | SelectField
  | SlugField
  | TextareaField
  | TextField
  | UploadField;
