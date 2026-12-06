import { queueGuess } from "@root/controllers/bots/tenthings/guesses";
import { convertWebUserToPlayer } from "@root/controllers/bots/tenthings/providers/web";
import { getWebGame, toWebGameView } from "@root/controllers/bots/tenthings/providers/web/games";
import { GuestResult, signInGuest } from "@root/controllers/bots/tenthings/providers/web/guests";
import { isGuestOrigin } from "@root/guestOrigins";
import { dispatch } from "@tenthings/engine/queue";
import { getPlayerName } from "@tenthings/players";
import { Router, Request, Response } from "express";

export const tenthingsWebBotRoute = Router();

const GUEST_STATUS: Record<Extract<GuestResult, { ok: false }>["reason"], number> = {
  invalid: 400,
  wrongSecret: 401,
  banned: 403,
  taken: 409,
  locked: 429,
};

/** Signs a guest in by name and secret, from a guest origin only (see guestOrigins.ts). */
tenthingsWebBotRoute.post("/guest", async (req: Request, res: Response) => {
  if (!isGuestOrigin(req.headers.origin)) {
    res.sendStatus(403);
    return;
  }
  const result = await signInGuest(req.body?.name, req.body?.secret);
  if (result.ok) res.json(result.token);
  else res.sendStatus(GUEST_STATUS[result.reason]);
});

tenthingsWebBotRoute.get("/:id", async (req: Request, res: Response) => {
  res.json(toWebGameView(await getWebGame(Number(req.params.id))));
});

/**
 * The web Game and the request's Player in it, or null once the request is refused: a signed-in
 * User may play from here, a guest only from a guest origin.
 */
const requirePlayer = async (req: Request, res: Response) => {
  const { isAuthorized, isGuest } = res.locals;
  if (!isAuthorized && !isGuest) {
    res.sendStatus(401);
    return null;
  }
  if (isGuest && !isGuestOrigin(req.headers.origin)) {
    res.sendStatus(403);
    return null;
  }
  const game = await getWebGame(Number(req.params.id));
  const player = await convertWebUserToPlayer(game, res.locals.user!);
  return { game, player };
};

tenthingsWebBotRoute.post("/:id/answer", async (req: Request, res: Response) => {
  const seat = await requirePlayer(req, res);
  if (!seat) return;
  await queueGuess(seat.game, seat.player, req.body.answer);
  res.sendStatus(200);
});

tenthingsWebBotRoute.post("/:id/hint", async (req: Request, res: Response) => {
  const seat = await requirePlayer(req, res);
  if (!seat) return;
  const { game, player } = seat;
  dispatch({
    type: "hint",
    gameId: String(game._id),
    actor: { playerId: String(player._id), name: getPlayerName(player) },
  });
  res.sendStatus(200);
});

tenthingsWebBotRoute.post("/:id/skip", async (req: Request, res: Response) => {
  const seat = await requirePlayer(req, res);
  if (!seat) return;
  const { game, player } = seat;
  dispatch({
    type: "skip",
    gameId: String(game._id),
    actor: { playerId: String(player._id), name: getPlayerName(player) },
  });
  res.sendStatus(200);
});
