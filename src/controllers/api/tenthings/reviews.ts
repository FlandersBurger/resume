import { NextFunction, Request, Response, Router } from "express";
import { Types } from "mongoose";

import { canUseClaude } from "@api/tenthings/claude-access";
import { List, ListReview } from "@models/index";
import type { IList } from "@models/tenthings/list";
import type { IListReview } from "@models/tenthings/listReview";
import { countDueLists, prepareReviews, vetForReview } from "@tenthings/reviews";
import { validCategories } from "@tenthings/vetting";
import { reconcileSuggestions } from "@utils/list-suggestions";

// Lists due for a refresh that Claude has vetted, waiting for an admin to pick what to apply. Vetting itself
// is billed, so only the owner can start it here. The page saves the
// picks through the Lists API, like the editor does, and then closes the review here.
export const tenthingsReviewsRoute = Router();

tenthingsReviewsRoute.use((_: Request, res: Response, next: NextFunction) => {
  if (!res.locals.isAdmin) res.sendStatus(401);
  else next();
});

tenthingsReviewsRoute.param("id", (_req, res, next, id) => {
  if (Types.ObjectId.isValid(id)) next();
  else res.sendStatus(404);
});

const LIST_FIELDS = "name description source language categories difficulty frequency plays modifyDate values";

/** The review with its List, its suggestions lined up with the List as it is now. */
const withList = (review: IListReview, list: IList) => ({
  ...review,
  suggestions: reconcileSuggestions(review.suggestions ?? {}, list, validCategories),
  list,
});

const sendReview = async (res: Response, id: Types.ObjectId) => {
  const review = await ListReview.findById(id).lean<IListReview>();
  const list = review && (await List.findById(review.list).select(LIST_FIELDS).lean<IList>());
  if (!review || !list) res.sendStatus(404);
  else res.json(withList(review, list));
};

tenthingsReviewsRoute.get("/", async (_: Request, res: Response) => {
  const reviews = await ListReview.find({ status: "pending" }).sort({ date: 1, _id: 1 }).lean<IListReview[]>();
  const found = await List.find({ _id: { $in: reviews.map(({ list }) => list) } })
    .select(LIST_FIELDS)
    .lean<IList[]>();
  const lists = new Map(found.map((list) => [String(list._id), list]));
  // A List deleted or merged away has nothing left to review.
  const gone = reviews.filter(({ list }) => !lists.has(String(list)));
  if (gone.length) await ListReview.deleteMany({ _id: { $in: gone.map(({ _id }) => _id) } });
  res.json({
    reviews: reviews.flatMap((review) => {
      const list = lists.get(String(review.list));
      return list ? [withList(review, list)] : [];
    }),
    due: await countDueLists(),
  });
});

/** Vets the next due List right away. */
tenthingsReviewsRoute.post("/next", async (_: Request, res: Response) => {
  if (!canUseClaude(res)) {
    res.sendStatus(401);
    return;
  }
  const [prepared] = await prepareReviews(1);
  if (!prepared) res.status(404).json({ error: "No list is due for a refresh." });
  else if (prepared.review.status === "failed") res.status(502).json({ error: prepared.review.error });
  else await sendReview(res, prepared.review._id);
});

/** Vets a waiting List again, replacing its suggestions. */
tenthingsReviewsRoute.post("/:id/vet", async (req: Request<{ id: string }>, res: Response) => {
  if (!canUseClaude(res)) {
    res.sendStatus(401);
    return;
  }
  const review = await ListReview.findOne({ _id: req.params.id, status: "pending" }).lean<IListReview>();
  const list = review && (await List.findById(review.list).lean<IList>());
  if (!review || !list) {
    res.sendStatus(404);
    return;
  }
  try {
    const { cost, ...vetted } = await vetForReview(list, String(req.body?.instruction ?? ""));
    const fields = (["suggestions", "english", "checks", "error"] as const).map((field) => [field, vetted[field]]);
    await ListReview.updateOne(
      { _id: review._id },
      {
        $inc: { cost },
        $set: Object.fromEntries(fields.filter(([, value]) => value !== undefined)),
        // What this run didn't produce goes, so old checks never sit next to new suggestions.
        $unset: Object.fromEntries(fields.flatMap(([field, value]) => (value === undefined ? [[field, ""]] : []))),
      },
    );
  } catch (error) {
    console.error(error);
    res.status(502).json({ error: error instanceof Error ? error.message : "Claude couldn't vet this list." });
    return;
  }
  await sendReview(res, review._id);
});

/** Closes a review. Applied or dismissed, the List counts as fresh for another cadence. */
tenthingsReviewsRoute.put("/:id", async (req: Request<{ id: string }>, res: Response) => {
  const status = req.body?.status;
  if (status !== "applied" && status !== "dismissed") {
    res.sendStatus(400);
    return;
  }
  const now = new Date();
  const review = await ListReview.findOneAndUpdate(
    { _id: req.params.id, status: "pending" },
    { $set: { status, decidedDate: now } },
  ).lean<IListReview>();
  if (!review) {
    res.sendStatus(404);
    return;
  }
  // Not an edit: `modifyDate` stays, so a List that was fine isn't announced as updated.
  await List.updateOne({ _id: review.list }, { $set: { reviewedDate: now } });
  res.sendStatus(200);
});
