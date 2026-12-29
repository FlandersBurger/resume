import redis from "@root/queue";
import bot from "@root/connections/telegram";
import { Player } from "@models/index";

/** How many new Games an account that has never answered may start in a day. */
export const NEW_GAMES_PER_DAY = 3;
const WINDOW_SECONDS = 24 * 60 * 60;

/**
 * Telegram accounts that speak for many people at once, so they can't be held to one person's limit:
 * GroupAnonymousBot (anonymous group admins), Channel_Bot (posts as a channel) and Telegram's service notices.
 */
const SHARED_ACCOUNTS = [1087968824, 136817688, 777000];

/** Whether the account has answered at least once, in any Game. */
const hasPlayed = async (userId: number) => Boolean(await Player.exists({ id: userId, answers: { $gt: 0 } }));

/**
 * Whether the sender may start a new Game in a chat the bot hasn't seen before. Accounts that have
 * played may start as many as they like; the rest may start a few per rolling day. Account farms
 * post in hundreds of fresh groups a day without ever answering, and would otherwise leave a Game
 * behind in each. The admin hears about it once per account, the first time it goes over.
 * Lets the Game through when Redis or Mongo can't be reached, rather than locking out new chats.
 */
export const mayCreateGame = async (userId: number): Promise<boolean> => {
  if (SHARED_ACCOUNTS.includes(userId)) return true;
  const key = `tenthings:newGames:${userId}`;
  try {
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, WINDOW_SECONDS);
    if (count <= NEW_GAMES_PER_DAY) return true;
    if (await hasPlayed(userId)) return true;
    if (count === NEW_GAMES_PER_DAY + 1) {
      bot.notifyAdmin(
        `Telegram user ${userId} tried to start more than ${NEW_GAMES_PER_DAY} games today without ever answering; ignoring their new chats for a day`,
      );
    }
    return false;
  } catch (error) {
    console.error("New game limit check failed", error);
    return true;
  }
};
