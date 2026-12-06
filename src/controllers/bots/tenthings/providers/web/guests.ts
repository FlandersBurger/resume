import bcrypt from "bcryptjs";
import { Types } from "mongoose";
import { User } from "@models/index";
import redis from "@root/queue";
import { issueToken } from "@root/tokens";

/** 2–20 letters, digits, spaces, `_` or `-`. */
const NAME = /^[\p{L}\p{N} _-]{2,20}$/u;
/** bcrypt only reads the first 72 bytes. */
const SECRET_MIN = 6;
const SECRET_MAX = 72;

/** Wrong secrets allowed for a name before it is locked for LOCK_SECONDS. */
export const MAX_FAILURES = 5;
const LOCK_SECONDS = 15 * 60;

export type GuestResult =
  { ok: true; token: string } | { ok: false; reason: "invalid" | "wrongSecret" | "locked" | "taken" | "banned" };

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const failuresKey = (name: string) => `guest-fail:${name.toLowerCase()}`;

/** The name a guest asked for, tidied, or null when it breaks the rules. */
export const cleanGuestName = (name: unknown): string | null => {
  if (typeof name !== "string") return null;
  const cleaned = name.trim().replace(/\s+/g, " ");
  return NAME.test(cleaned) ? cleaned : null;
};

const isValidSecret = (secret: unknown): secret is string =>
  typeof secret === "string" && secret.length >= SECRET_MIN && secret.length <= SECRET_MAX;

/**
 * Signs a guest in by name and secret. A free name becomes a new guest; a guest's own name with
 * its secret signs back in to it, from any browser. A guest keeps only its name, the secret's
 * hash and timestamps. Names are unique across all Users, case ignored, and a registered User's
 * name is never handed out.
 */
export const signInGuest = async (rawName: unknown, secret: unknown): Promise<GuestResult> => {
  const name = cleanGuestName(rawName);
  if (!name || !isValidSecret(secret)) return { ok: false, reason: "invalid" };

  const existing = await User.findOne({ username: { $regex: `^${escapeRegex(name)}$`, $options: "i" } }).select(
    "+password",
  );
  if (!existing) {
    const guest = new User(
      { _id: new Types.ObjectId(), username: name, guest: true, password: await bcrypt.hash(secret, 10) },
      null,
      { defaults: false },
    );
    await guest.save();
    console.log(`Guest ${name} joined`);
    return { ok: true, token: issueToken(guest.id) };
  }
  if (!existing.guest) return { ok: false, reason: "taken" };
  if (existing.banned) return { ok: false, reason: "banned" };

  const key = failuresKey(name);
  if (Number(await redis.get(key)) >= MAX_FAILURES) return { ok: false, reason: "locked" };
  if (!(await bcrypt.compare(secret, existing.password ?? ""))) {
    const failures = await redis.incr(key);
    if (failures === 1) await redis.expire(key, LOCK_SECONDS);
    return { ok: false, reason: failures >= MAX_FAILURES ? "locked" : "wrongSecret" };
  }
  await redis.del(key);
  return { ok: true, token: issueToken(existing.id) };
};
