import { Response } from "express";
import * as Claude from "@root/connections/claude";

/** Claude reviews are billed to the site owner's API key, so only the owner (CLAUDE_OWNER_ID) can run them. */
export const canUseClaude = (res: Response) =>
  Claude.isConfigured() &&
  !!process.env.CLAUDE_OWNER_ID &&
  res.locals.isAuthorized &&
  String(res.locals.user?._id) === process.env.CLAUDE_OWNER_ID;
