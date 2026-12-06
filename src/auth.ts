import { NextFunction, Request, Response } from "express";

import UserModels from "@models/user";
import { RENEWED_TOKEN_HEADER, readToken, renewal } from "@root/tokens";
import { isSiteOwner } from "@root/owner";
const User = UserModels();

/** A test account whose token must never authorize anything. */
const BLOCKED_USER_ID = "5ece428af848aa2fc392d099";

/**
 * Signs the request in from its `X-Auth` token. A missing, bad or expired token leaves it
 * anonymous, never a 500; database errors still throw. A token past half its life comes back
 * renewed in the X-Auth-Renewed header, so a User who keeps visiting stays signed in. A guest is
 * never authorized: it is marked `isGuest`, which only the Ten Things web routes accept.
 */
export default async (req: Request, res: Response, next: NextFunction) => {
  res.locals.isAuthorized = false;
  res.locals.isAdmin = false;
  res.locals.isGuest = false;
  res.locals.isOwner = false;
  const token = req.headers["x-auth"];
  const claims = typeof token === "string" && token ? readToken(token) : null;
  const user = claims ? await User.findOne({ _id: claims.userid }) : null;
  if (claims && user) {
    res.locals.user = user;
    res.locals.isGuest = !!user.guest;
    res.locals.isAuthorized = !user.guest && String(user._id) !== BLOCKED_USER_ID;
    res.locals.isAdmin = !user.guest && !!user.admin;
    res.locals.isOwner = res.locals.isAuthorized && isSiteOwner(user);
    const renewed = user.banned ? null : renewal(claims);
    if (renewed) res.setHeader(RENEWED_TOKEN_HEADER, renewed);
  }
  next();
};
