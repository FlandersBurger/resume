import { Model } from "mongoose";

import UserModels, { IUser } from "./user";
import JokeModels, { IJoke } from "./joke";
import PostModels, { IPost } from "./post";
import ListModels, { IList } from "./tenthings/list";
import ListReviewModels, { IListReview } from "./tenthings/listReview";
import GameModels, { IGame } from "./tenthings/game";
import GameRoundModels, { IGameRound } from "./tenthings/gameround";
import MinigameModels, { IMinigame } from "./tenthings/minigame";
import PlayerModels, { IPlayer } from "./tenthings/player";
import StatsModels, { IStats } from "./tenthings/stats";
import SassModels, { ISass } from "./tenthings/sass";
import CareLogModels, { ICareLog } from "./careLog";

export const User: Model<IUser> = UserModels();
export const Joke: Model<IJoke> = JokeModels();
export const Post: Model<IPost> = PostModels();
export const List: Model<IList> = ListModels();
export const ListReview: Model<IListReview> = ListReviewModels();
export const Game: Model<IGame> = GameModels();
export const GameRound: Model<IGameRound> = GameRoundModels();
export const Minigame: Model<IMinigame> = MinigameModels();
export const Player: Model<IPlayer> = PlayerModels();
export const Stats: Model<IStats> = StatsModels();
export const Sass: Model<ISass> = SassModels();
export const CareLog: Model<ICareLog> = CareLogModels();

export const UserBackup: Model<IUser> = UserModels("backup");
export const JokeBackup: Model<IJoke> = JokeModels("backup");
export const PostBackup: Model<IPost> = PostModels("backup");
export const ListBackup: Model<IList> = ListModels("backup");
export const GameBackup: Model<IGame> = GameModels("backup");
export const GameRoundBackup: Model<IGameRound> = GameRoundModels("backup");
export const MinigameBackup: Model<IMinigame> = MinigameModels("backup");
export const PlayerBackup: Model<IPlayer> = PlayerModels("backup");
export const StatsBackup: Model<IStats> = StatsModels("backup");
export const SassBackup: Model<ISass> = SassModels("backup");
export const CareLogBackup: Model<ICareLog> = CareLogModels("backup");
