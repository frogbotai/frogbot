/**
 * The `history.state` key on an entry the admin moved to another page with `history.replaceState`,
 * so the view stays mounted. A host whose router can't restore such an entry on Back or Forward
 * navigates to it instead.
 */
export const shallowRouteState = 'frogbotShallowRoute';

/**
 * The event a host fires on `window` when it takes a Back or Forward to a shallow entry from its
 * router and stops the `popstate`, so admin listeners that need every history move still see it.
 */
export const shallowPopEvent = 'frogbot:shallow-popstate';
