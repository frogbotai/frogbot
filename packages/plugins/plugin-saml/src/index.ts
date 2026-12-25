import {
  type CollectionConfig,
  definePlugin,
  enableSignIn,
  flattenTopLevelFields,
  type Plugin,
} from 'frogbot';

import { samlEndpoints } from './endpoints.js';
import { isSecureURL, type SamlPluginOptions, validateOptions } from './options.js';
import { isSubjectsField, SUBJECTS_FIELD, subjectsField } from './subject.js';

export { samlError, type SamlErrorCode } from './errors.js';
export type { SamlIdentityProvider, SamlPluginOptions, SamlSource } from './options.js';

/** One instance's button, as the admin's `afterLogin` component reads it from `custom['plugin-saml']`. */
export type SamlButton = { slug: string; label: string };

const BUTTONS = '@frogbotai/plugin-saml/rsc#SamlSignInButtons';

const buttonsOf = (collection: CollectionConfig): SamlButton[] => {
  const value: unknown = collection.custom?.['plugin-saml'];

  return Array.isArray(value) ? (value as SamlButton[]) : [];
};

const samlPlugin = definePlugin<SamlPluginOptions>({
  slug: 'plugin-saml',
  plugin: ({ config, options }) => {
    validateOptions(options);

    let server: URL | undefined;

    try {
      server = new URL(config.serverURL ?? '');
    } catch {
      server = undefined;
    }

    if (!server || !isSecureURL(server) || server.pathname !== '/' || server.search) {
      throw new Error(
        '[plugin-saml] `serverURL` is required: an https origin (http only on localhost), e.g. https://app.example.com.',
      );
    }

    const target = config.collections.find(({ slug }) => slug === options.collection);
    if (!target?.auth) {
      throw new Error(
        `[plugin-saml] Auth collection '${options.collection}' must exist and have auth enabled.`,
      );
    }

    const buttons = buttonsOf(target);
    if (buttons.some(({ slug }) => slug === options.slug)) {
      throw new Error(
        `[plugin-saml] Two instances use slug '${options.slug}' on '${options.collection}'.`,
      );
    }

    const signIn = typeof target.auth === 'object' ? (target.auth.signIn ?? []) : [];
    if (signIn.some(({ slug }) => slug === options.slug)) {
      throw new Error(
        `[plugin-saml] '${options.slug}' is already a sign-in slug on '${options.collection}'. Give the SAML instance another slug.`,
      );
    }

    const existing = flattenTopLevelFields(target.fields).find(
      (field) => 'name' in field && field.name === SUBJECTS_FIELD,
    );

    if (existing && !isSubjectsField(existing)) {
      throw new Error(
        `[plugin-saml] '${options.collection}' already defines a '${SUBJECTS_FIELD}' field. The plugin adds its own, which nobody can change through the API; remove that field or rename it.`,
      );
    }

    const enabled = enableSignIn(target);
    const afterLogin = config.admin?.components?.afterLogin ?? [];
    const needsField = options.subject !== undefined && !existing;

    return {
      ...config,
      admin: {
        ...config.admin,
        components: {
          ...config.admin?.components,
          afterLogin: afterLogin.includes(BUTTONS) ? afterLogin : [...afterLogin, BUTTONS],
        },
      },
      collections: config.collections.map((collection) =>
        collection === target
          ? {
              ...enabled,
              custom: {
                ...enabled.custom,
                'plugin-saml': [...buttons, { slug: options.slug, label: options.label }],
              },
              fields: needsField ? [...target.fields, subjectsField] : target.fields,
              endpoints: [
                ...samlEndpoints(options, {
                  errorURL:
                    typeof target.auth === 'object' ? target.auth.signInErrorURL : undefined,
                }),
                ...(target.endpoints ?? []),
              ],
            }
          : collection,
      ),
    };
  },
});

/**
 * SAML 2.0 single sign-on for an auth collection. List it once per identity provider. The login
 * page shows "Continue with <label>", people are matched by email, and `access.create`,
 * `beforeSignIn` hooks such as two-factor and the sign-in session apply as for OAuth sign-in.
 *
 * @example
 * plugins: [
 *   saml({
 *     collection: 'users',
 *     slug: 'okta',
 *     label: 'Okta',
 *     idp: { entityId, ssoUrl, certificates: [cert] },
 *     email: { from: 'nameID' },
 *   }),
 * ]
 */
export function saml(options: SamlPluginOptions): Plugin {
  return samlPlugin(options);
}
