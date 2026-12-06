import { NextFunction, Request, Response } from "express";
import { RENEWED_TOKEN_HEADER } from "@root/tokens";
import { isGuestOrigin } from "@root/guestOrigins";

/**
 * Lets the guest origins (see guestOrigins.ts) call the routes it is mounted on from their own
 * pages. Other origins get no CORS headers, so browsers keep their pages out.
 */
export default (req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  res.setHeader("Vary", "Origin");
  if (!isGuestOrigin(origin)) {
    next();
    return;
  }
  res.setHeader("Access-Control-Allow-Origin", origin!);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Auth");
  res.setHeader("Access-Control-Expose-Headers", RENEWED_TOKEN_HEADER);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST");
  res.setHeader("Access-Control-Max-Age", "600");
  if (req.method === "OPTIONS") res.sendStatus(204);
  else next();
};
