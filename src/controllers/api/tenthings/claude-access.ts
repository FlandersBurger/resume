import { Response } from "express";
import * as Claude from "@root/connections/claude";
import { isSiteOwner } from "@root/owner";

/** Claude reviews are billed to the site owner's API key, so only the owner (CLAUDE_OWNER_ID) can run them. */
export const canUseClaude = (res: Response) =>
  Claude.isConfigured() && !!res.locals.isAuthorized && isSiteOwner(res.locals.user);
