import redis from "@root/queue";
import bot from "@root/connections/telegram";

/** How many new Games one Telegram account may start in a day. Real players rarely start more than one. */
export const NEW_GAMES_PER_DAY = 3;
const WINDOW_SECONDS = 24 * 60 * 60;

/**
 * Telegram accounts that speak for many people at once, so they can't be held to one person's limit:
 * GroupAnonymousBot (anonymous group admins), Channel_Bot (posts as a channel) and Telegram's service notices.
 */
const SHARED_ACCOUNTS = [1087968824, 136817688, 777000];

/**
 * Whether the sender may start a new Game in a chat the bot hasn't seen before, counted per account
 * over a rolling day. Account farms post in hundreds of fresh groups a day and would otherwise leave
 * a Game behind in each. The admin hears about it once per account, the first time it goes over.
 * Lets the Game through when Redis can't be reached, rather than locking out new chats.
 */
export const mayCreateGame = async (userId: number): Promise<boolean> => {
  if (SHARED_ACCOUNTS.includes(userId)) return true;
  const key = `tenthings:newGames:${userId}`;
  try {
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, WINDOW_SECONDS);
    if (count === NEW_GAMES_PER_DAY + 1) {
      bot.notifyAdmin(
        `Telegram user ${userId} tried to start more than ${NEW_GAMES_PER_DAY} games today; ignoring their new chats for a day`,
      );
    }
    return count <= NEW_GAMES_PER_DAY;
  } catch (error) {
    console.error("New game limit check failed", error);
    return true;
  }
};
