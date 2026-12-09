import type { SanitizedConfig, TextField } from 'payload';

/**
 * Payload's dashboard keeps only the widget data its fields declare, so FrogBot declares
 * `collection-query`'s `data.fields` (the facts a row shows after its title) on Payload's built-in
 * widget. Apps set it in code, so the widget's edit drawer keeps it hidden.
 */
export function declareWidgetFields(built: SanitizedConfig): SanitizedConfig {
  const widget = built.admin.dashboard?.widgets.find(({ slug }) => slug === 'collection-query');

  if (!widget || widget.fields?.some((field) => 'name' in field && field.name === 'fields')) {
    return built;
  }

  const facts: TextField = {
    name: 'fields',
    type: 'text',
    access: {},
    admin: { hidden: true },
    hasMany: true,
    hooks: {},
    label: 'Fields',
    validate: () => true,
  };

  widget.fields = [...(widget.fields ?? []), facts];

  return built;
}
