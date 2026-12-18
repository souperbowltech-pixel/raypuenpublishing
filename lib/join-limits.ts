/**
 * The sign up limits shared by every way a body registers itself: through a
 * body's link (/api/join) and through a sharer's church link (/api/join/s).
 * Both count against the same keys, so one route cannot be used to get round
 * the other's limits.
 */

export const DAY_MS = 24 * 60 * 60_000;

/**
 * Sign up attempts per connection per hour. A Conference office may register
 * several churches from one desk, so this leaves room. Every attempt that
 * passes the field checks counts, including one refused as a duplicate.
 */
export const SIGNUPS_PER_HOUR = 10;
/** Emails to one address per day, so the form cannot be used to flood someone's inbox. */
export const SIGNUPS_PER_ADDRESS_PER_DAY = 3;
/** All sign ups across the site per day: a ceiling for Ray's inbox and the email plan, whatever else is got around. */
export const SIGNUPS_PER_DAY = 200;
/** Churches one sharer's link can register per day; Ray confirms each one by hand. */
export const SIGNUPS_PER_SHARER_LINK_PER_DAY = 5;

export const NOT_A_LINK = "This sign up link is not valid. Please check it with the person who sent it to you.";
export const UNAVAILABLE = "We could not complete your sign up right now. Please try again in a few minutes.";
