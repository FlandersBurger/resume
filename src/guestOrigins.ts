/**
 * The other websites allowed to play Ten Things with guest accounts. A guest can only be created
 * or play from one of these origins; to let another site in, add its origin here.
 */
export const GUEST_ORIGINS = ["https://www.cosmicforce.dev", "https://cosmicforce.dev"];

const LOCALHOST = /^http:\/\/localhost(:\d+)?$/;

/** Whether `origin` (a request's Origin header) may use guest accounts. Outside production, localhost may too. */
export const isGuestOrigin = (origin?: string): boolean =>
  !!origin && (GUEST_ORIGINS.includes(origin) || (process.env.NODE_ENV !== "production" && LOCALHOST.test(origin)));
