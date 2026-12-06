import { Model, Schema, Types } from "mongoose";
import db from "@root/db";
import { QueueOrder } from "@utils/karaoke";

export interface IKaraokeEntry {
  _id: Types.ObjectId;
  videoId: string;
  title: string;
  singer: string;
  /** The guest's device, from their localStorage. Not a secret: it only scopes "your own songs". */
  clientId: string;
  addedAt: Date;
}

export interface IKaraokePlayed extends IKaraokeEntry {
  playedAt: Date;
  skipped: boolean;
}

export interface IKaraokeSettings {
  order: QueueOrder;
  interludeSeconds: number;
  tts: boolean;
  guestsEditOwn: boolean;
  guestsControlAll: boolean;
  /** Most songs one guest may have waiting; 0 is no limit. */
  maxPerSinger: number;
}

/**
 * idle: nothing to sing. interlude: `current` is announced, counting down to `interludeEndsAt`.
 * playing: `current` is on screen. paused: `current` held, from `pausedPhase`.
 */
export type KaraokePhase = "idle" | "interlude" | "playing" | "paused";

export interface IKaraokeRoom {
  _id: Types.ObjectId;
  code: string;
  owner: Types.ObjectId;
  active: boolean;
  settings: IKaraokeSettings;
  phase: KaraokePhase;
  pausedPhase?: "interlude" | "playing";
  current?: IKaraokeEntry | null;
  interludeEndsAt?: Date | null;
  /** When `current` would have started had it never been paused; a reloaded TV seeks from here. */
  startedAt?: Date | null;
  pausedAt?: Date | null;
  queue: Types.DocumentArray<IKaraokeEntry & Types.Subdocument>;
  played: IKaraokePlayed[];
  lastActivityAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export const ROOM_IDLE_TTL_SECONDS = 7 * 24 * 60 * 60;

const entryFields = {
  videoId: { type: String, required: true },
  title: { type: String, required: true },
  singer: { type: String, required: true },
  clientId: { type: String, required: true },
  addedAt: { type: Date, required: true, default: Date.now },
};

const entrySchema = new Schema<IKaraokeEntry>(entryFields);
const playedSchema = new Schema<IKaraokePlayed>({
  ...entryFields,
  playedAt: { type: Date, required: true },
  skipped: { type: Boolean, default: false },
});

const roomSchema = new Schema<IKaraokeRoom>(
  {
    code: { type: String, required: true, unique: true },
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true },
    active: { type: Boolean, default: true },
    settings: {
      order: { type: String, enum: ["fifo", "roundRobin"], default: "fifo" },
      interludeSeconds: { type: Number, default: 15 },
      tts: { type: Boolean, default: false },
      guestsEditOwn: { type: Boolean, default: true },
      guestsControlAll: { type: Boolean, default: false },
      maxPerSinger: { type: Number, default: 0 },
    },
    phase: { type: String, enum: ["idle", "interlude", "playing", "paused"], default: "idle" },
    pausedPhase: { type: String, enum: ["interlude", "playing"] },
    current: { type: entrySchema, default: null },
    interludeEndsAt: { type: Date, default: null },
    startedAt: { type: Date, default: null },
    pausedAt: { type: Date, default: null },
    queue: { type: [entrySchema], default: [] },
    played: { type: [playedSchema], default: [] },
    lastActivityAt: { type: Date, default: Date.now },
  },
  // Guests add songs at the same time; a save over someone else's change retries instead of losing it
  { timestamps: true, optimisticConcurrency: true },
);

roomSchema.index({ owner: 1, active: 1 });
// A party nobody has touched for a week is gone, code and all
roomSchema.index({ lastActivityAt: 1 }, { expireAfterSeconds: ROOM_IDLE_TTL_SECONDS });

const KaraokeRoom: { [key: string]: Model<IKaraokeRoom> } = {};
for (const name in db) {
  KaraokeRoom[name] = db[name].model<IKaraokeRoom>("KaraokeRoom", roomSchema);
}

export default (database = "master") => KaraokeRoom[database];
