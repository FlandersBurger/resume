import { NextFunction, Request, Response } from "express";

const IN_FLIGHT_TIMEOUT_MS = 60_000;

type Entry = { body: unknown; expiresAt: number };

/**
 * Caches the JSON of successful GET responses per URL for `ttlMs`, and makes concurrent requests for a URL that
 * is not cached yet wait for the first one instead of each running the same query. Only for routes whose
 * answer is the same for every visitor. At most `maxEntries` URLs are kept, so varying the query string can't
 * grow it without bound.
 */
export const responseCache = (ttlMs: number, maxEntries = 500) => {
  const cache = new Map<string, Entry>();
  const inFlight = new Map<string, Promise<unknown>>();

  const remember = (key: string, body: unknown) => {
    const now = Date.now();
    for (const [k, entry] of cache) if (entry.expiresAt <= now) cache.delete(k);
    while (cache.size >= maxEntries) cache.delete(cache.keys().next().value!);
    cache.set(key, { body, expiresAt: now + ttlMs });
  };

  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET") return next();
    const key = req.originalUrl;

    const hit = cache.get(key);
    if (hit && hit.expiresAt > Date.now()) return void res.json(hit.body);

    const pending = inFlight.get(key);
    // A follower answers with the leader's result; if the leader failed, it runs the route itself.
    if (pending)
      return void pending.then(
        (body) => res.json(body),
        () => next(),
      );

    let settle!: { resolve: (body: unknown) => void; reject: () => void };
    const promise = new Promise<unknown>((resolve, reject) => (settle = { resolve, reject }));
    promise.catch(() => {}); // a failure with no followers waiting is not an unhandled rejection
    inFlight.set(key, promise);

    let settled = false;
    let timer: NodeJS.Timeout | undefined;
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

    const json = res.json.bind(res);
    res.json = (body: unknown) => {
      finish(body);
      return json(body);
    };
    // The route threw or answered without json: nothing to share. A client that hangs up early doesn't count:
    // the route still runs to res.json, and its result is still worth caching. The timer is a backstop for a
    // route that never answers, so followers aren't left waiting forever.
    res.on("finish", () => finish());
    timer = setTimeout(() => finish(), IN_FLIGHT_TIMEOUT_MS).unref();
    next();
  };
};
