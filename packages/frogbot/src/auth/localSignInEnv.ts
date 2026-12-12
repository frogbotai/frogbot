/**
 * The variable the FrogBot CLI sets on the app server it runs on this computer: `1` for `frogbot dev`,
 * `frogbot up` and `frogbot up --dev`, `0` for `frogbot start` and `frogbot up --autostart`. Set on the
 * child, so the app's `.env` can't override it there.
 */
export const LOCAL_SIGN_IN_ENV = 'FROGBOT_LOCAL_SIGN_IN';
