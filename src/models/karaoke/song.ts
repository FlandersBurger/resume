import { Model, Schema, Types } from "mongoose";
import db from "@root/db";

/** Every song ever queued in any room, so guests can find what people sang before. No singers. */
export interface IKaraokeSong {
  _id: Types.ObjectId;
  videoId: string;
  title: string;
  timesQueued: number;
  /** Times it ran past PLAYED_AFTER_MS instead of being skipped early. */
  timesPlayed: number;
  lastSungAt?: Date;
  /** YouTube views when the seed script added it; ranks seeded songs nobody has sung yet. */
  views?: number;
  createdAt: Date;
  updatedAt: Date;
}

const songSchema = new Schema<IKaraokeSong>(
  {
    videoId: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    timesQueued: { type: Number, default: 0 },
    timesPlayed: { type: Number, default: 0 },
    lastSungAt: { type: Date },
    views: { type: Number },
  },
  { timestamps: true },
);

songSchema.index({ timesPlayed: -1, timesQueued: -1, views: -1 });

const KaraokeSong: { [key: string]: Model<IKaraokeSong> } = {};
for (const name in db) {
  KaraokeSong[name] = db[name].model<IKaraokeSong>("KaraokeSong", songSchema);
}

export default (database = "master") => KaraokeSong[database];
