import { NextFunction, Request, Response } from "express";

const IN_FLIGHT_TIMEOUT_MS = 60_000;

type Entry = { body: unknown; freshUntil: number; staleUntil: number };

type Options = {
  /** At most this many URLs are kept, so varying the query string can't grow the cache without bound. */
  maxEntries?: number;
  /**
   * How long past `ttlMs` an answer may still be served. A request in that window gets the old answer at once and
   * runs the route in the background to refresh it, so no visitor waits on the query while an answer exists.
   */
  staleMs?: number;
};

/**
 * Caches the JSON of successful GET responses per URL for `ttlMs`, and makes concurrent requests for a URL that
 * is not cached yet wait for the first one instead of each running the same query. Only for routes whose
 * answer is the same for every visitor.
 */
export const responseCache = (ttlMs: number, { maxEntries = 500, staleMs = 0 }: Options = {}) => {
  const cache = new Map<string, Entry>();
  const inFlight = new Map<string, Promise<unknown>>();

  const remember = (key: string, body: unknown) => {
    const now = Date.now();
    for (const [k, entry] of cache) if (entry.staleUntil <= now) cache.delete(k);
    cache.delete(key); // re-inserted below, so it counts as the newest
    while (cache.size >= maxEntries) cache.delete(cache.keys().next().value!);
    cache.set(key, { body, freshUntil: now + ttlMs, staleUntil: now + ttlMs + staleMs });
  };

  /** Marks `key` as being computed; the returned `finish` caches the body (or, without one, gives up). */
  const lead = (key: string, res: Response) => {
    let settle!: { resolve: (body: unknown) => void; reject: () => void };
    const promise = new Promise<unknown>((resolve, reject) => (settle = { resolve, reject }));
    promise.catch(() => {}); // a failure with no followers waiting is not an unhandled rejection
    inFlight.set(key, promise);

    let settled = false;
    // A backstop for a route that never answers, so followers aren't left waiting forever.
    const timer = setTimeout(() => finish(), IN_FLIGHT_TIMEOUT_MS).unref();
    const finish = (body?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      inFlight.delete(key);
      if (body !== undefined && res.statusCode < 400) {
        remember(key, body);
        settle.resolve(body);
      } else settle.reject();
    };
    return finish;
  };

  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET") return next();
    const key = req.originalUrl;
    const now = Date.now();

    const hit = cache.get(key);
    if (hit && hit.freshUntil > now) return void res.json(hit.body);

    if (hit && hit.staleUntil > now) {
      res.json(hit.body);
      if (inFlight.has(key)) return; // already being refreshed
      const finish = lead(key, res);
      // The route answers into the cache only. It runs once the old answer has gone out: if it fails, Express
      // can only close the connection, and that must not cut the old answer short.
      res.json = (body: unknown) => {
        finish(body);
        return res;
      };
      res.once("close", () => next()); // also once a client that hung up is gone
      return;
    }

    const pending = inFlight.get(key);
    // A follower answers with the leader's result; if the leader failed, it runs the route itself.
    if (pending)
      return void pending.then(
        (body) => res.json(body),
        () => next(),
      );

    const finish = lead(key, res);
    const json = res.json.bind(res);
    res.json = (body: unknown) => {
      finish(body);
      return json(body);
    };
    // The route threw or answered without json: nothing to share. A client that hangs up early doesn't count:
    // the route still runs to res.json, and its result is still worth caching.
    res.on("finish", () => finish());
    next();
  };
};
