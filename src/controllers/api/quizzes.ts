import { Request, Response, Router } from "express";
import path from "path";
import fs from "fs";

export const quizzesRoute = Router();

// The picture quizzes come from Uplink (/api/site/quiz/:slug); only the animal sounds stay in the repo.
quizzesRoute.get("/:id", (req: Request, res: Response) => {
  if (req.params.id !== "animals") return res.sendStatus(401);
  const files = fs.readdirSync(path.resolve(__dirname, "../../../sounds/animals"));
  if (files.length === 0) return res.sendStatus(404);
  return res.json(files.sort(() => Math.random() - 0.5));
});
