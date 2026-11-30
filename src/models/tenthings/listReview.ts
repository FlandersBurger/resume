import { Model, Schema, Types } from "mongoose";
import db from "@root/db";
import type { ListSuggestions, SuggestionCheck } from "@utils/list-suggestions";

/** Failed: Claude couldn't vet the List. Kept so the same List isn't paid for again the next day. */
export type ListReviewStatus = "pending" | "applied" | "dismissed" | "failed";

/** Claude's vetting of a List that was due for a refresh, waiting for an admin to pick what to apply. */
export interface IListReview {
  _id: Types.ObjectId;
  list: Types.ObjectId;
  status: ListReviewStatus;
  /** Why the List came up, e.g. "Changes yearly" or "Oscars". */
  reason: string;
  suggestions?: ListSuggestions;
  /** The List's name and description in English, when the owner doesn't read its language. */
  english?: { name: string; description: string };
  /** The second opinion on each suggestion, when the owner doesn't read the List's language. */
  checks?: SuggestionCheck[];
  /** Why there's no second opinion, or why the vetting failed. */
  error?: string;
  /** What Claude cost, in dollars, over every run of this review. */
  cost: number;
  date: Date;
  decidedDate?: Date;
}

let ListReview: { [key: string]: Model<IListReview> } = {};

const listReviewSchema = new Schema<IListReview>(
  {
    list: { type: Schema.Types.ObjectId, ref: "List", required: true },
    status: { type: String, enum: ["pending", "applied", "dismissed", "failed"], required: true, default: "pending" },
    reason: { type: String, default: "" },
    // Written by the server only, always from reconciled suggestions.
    suggestions: { type: Schema.Types.Mixed, required: false },
    english: { type: Schema.Types.Mixed, required: false },
    checks: { type: Schema.Types.Mixed, required: false },
    error: { type: String, required: false },
    cost: { type: Number, required: true, default: 0 },
    date: { type: Date, required: true, default: Date.now },
    decidedDate: { type: Date, required: false },
  },
  // An empty array or object is an answer too ("no suggestions"), so it's kept.
  { minimize: false },
);

// A List waits for review at most once.
listReviewSchema.index({ list: 1 }, { unique: true, partialFilterExpression: { status: "pending" } });
listReviewSchema.index({ status: 1, date: 1 });

for (const name in db) {
  ListReview[name] = db[name].model<IListReview>("ListReview", listReviewSchema);
}

export default (database = "master") => ListReview[database];
