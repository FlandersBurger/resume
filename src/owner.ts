/**
 * The site owner: the one account (CLAUDE_OWNER_ID) allowed what costs the owner money or
 * reputation, like Claude reviews and adding YouTube videos to lists. Admins are not the owner.
 */
export const isSiteOwner = (user?: { _id: unknown } | null) =>
  !!process.env.CLAUDE_OWNER_ID && !!user && String(user._id) === process.env.CLAUDE_OWNER_ID;
