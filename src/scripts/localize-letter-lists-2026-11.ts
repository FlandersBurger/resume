// Stars the letter-count lists ("5-Letter Body Parts", "3-Letter Companies") and has them put into the other bot
// languages: written afresh per language when the answers change (body parts, countries), translated when they're
// names that stay the same (companies, bands). Ten of them were starred already but marked "can't be translated"
// (a "*" translationSkip) before letter lists were handled; that mark is cleared. The 14 lists added on 2026-11-29
// are new English letter lists written for this run.
//
// The writing is done by the server's translation queue worker, so --apply only works once the server runs the
// code that localizes letter lists. This script previews, stars, queues and reports. It imports no models:
// importing them would start the bots.
//
//   npx tsx --env-file=.env src/scripts/localize-letter-lists-2026-11.ts --names "5-Letter Body Parts,6-Letter Elements"
//                                                   dry run of those Lists: Claude writes them, nothing is saved
//   npx tsx --env-file=.env src/scripts/localize-letter-lists-2026-11.ts             dry run of every List below
//   npx tsx --env-file=.env src/scripts/localize-letter-lists-2026-11.ts --apply [--names …]
//                                                   backs them up, stars them, clears "*", queues them
import { writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { createConnection } from "mongoose";
import type { IList } from "@models/tenthings/list";
import { prepareTranslations } from "@tenthings/translations/prepare";
import { queueListTranslation } from "@tenthings/translations/queue";
import { EVERY_LANGUAGE, targetLanguages } from "@utils/list-translation";

const BACKUP = "lists_backup_letter_lists_2026_11";

/** The English originals, by name. */
const LISTS = [
  // Written afresh in each language.
  "4-Letter Country Names",
  "5-Letter Country Names",
  "6-Letter Country Names",
  "7-Letter Country Names",
  "8-Letter Country Names",
  "9-Letter Country Names",
  "10-Letter Country Names",
  "11-Letter Country Names",
  "≥ 12-Letter Country Names",
  "10+ Letter, One-Word Country Names",
  "4-Letter Country Capitals",
  "5-letter Country Capitals",
  "3-Letter Body Parts",
  "4-Letter Body Parts",
  "5-Letter Body Parts",
  "6-Letter Body Parts",
  "7-Letter Body Parts",
  "3-Letter Animals",
  "4-Letter Animals",
  "7-Letter Animals",
  "9-Letter Animals",
  "4-Letter Birds",
  "6-Letter Elements",
  "7-Letter Elements",
  "8-Letter Elements",
  "9-Letter Elements",
  "10+ Letter Elements",
  // Added 2026-11-29 for this run.
  "8-Letter Body Parts",
  "5-Letter Animals",
  "6-Letter Animals",
  "8-Letter Animals",
  "5-Letter Birds",
  "6-Letter Birds",
  "6-Letter Country Capitals",
  "6-Letter Fruits",
  "6-Letter Vegetables",
  "7-Letter Vegetables",
  "6-Letter Sports",
  "7-Letter Sports",
  "5-Letter Colours",
  "5-Letter Musical Instruments",
  // Names that stay the same: translated.
  "3-Letter Companies",
  "3-Letter Bands and Musicians",
  "4-Letter Bands and Musicians",
  "3-letter movies",
  "K-pop Boy Groups with 3 Letters",
];

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : undefined;
};

const main = async () => {
  const names =
    option("names")
      ?.split(",")
      .map((name) => name.trim()) ?? LISTS;
  const connection = await createConnection(process.env.MONGO_URL!).asPromise();
  const lists = connection.collection<IList>("lists");
  const selected = await lists
    .find({
      name: { $in: names },
      language: "EN" as IList["language"],
      enabled: true,
      translationOf: { $exists: false },
    })
    .toArray();
  const missing = names.filter((name) => !selected.some((list) => list.name === name));
  console.log(`${selected.length} Lists selected.${missing.length ? ` Not found: ${missing.join(", ")}` : ""}`);

  if (flag("apply")) {
    if (await connection.db!.listCollections({ name: BACKUP }).hasNext()) {
      console.log(`${BACKUP} already exists, from an earlier run; keeping it.`);
    } else {
      await lists.aggregate([{ $match: { _id: { $in: selected.map(({ _id }) => _id) } } }, { $out: BACKUP }]).toArray();
      console.log(`Backed up ${await connection.collection(BACKUP).countDocuments()} lists to ${BACKUP}`);
    }
    const { modifiedCount } = await lists.updateMany(
      { _id: { $in: selected.map(({ _id }) => _id) } },
      { $set: { starred: true }, $pull: { translationSkips: { language: EVERY_LANGUAGE } } },
    );
    console.log(`Starred or cleared ${modifiedCount} Lists.`);
    for (const list of selected) await queueListTranslation(list._id);
    console.log(`Queued ${selected.length} Lists. The server's worker writes them and reports each one.`);
    return;
  }

  // Dry run: the worker's own steps, with the "*" mark ignored as --apply would clear it.
  let cost = 0;
  const preview: object[] = [];
  for (const list of selected) {
    const root = {
      ...list,
      translationSkips: list.translationSkips?.filter(({ language }) => language !== EVERY_LANGUAGE),
    };
    const existing = await lists.distinct("language", { translationOf: list._id });
    const targets = targetLanguages(root.language, existing, root.translationSkips);
    console.log(`\n=== ${list.name} (${list.values.length} answers) → ${targets.join(", ") || "-"}`);
    if (!targets.length) continue;
    const prepared = await prepareTranslations(root, targets, existing.length > 0);
    cost += prepared.cost;
    console.log(`  ${prepared.localized ? "localized" : "translated"}, $${prepared.cost.toFixed(3)}`);
    for (const { language, reason } of prepared.skipped) console.log(`  ${language}: skipped (${reason})`);
    for (const { language, list: built, dropped, added, removed } of prepared.built) {
      const taken = await lists.findOne(
        { name: built.name, language: language as IList["language"], enabled: true },
        { collation: { locale: "en", strength: 1 }, projection: { name: 1 } },
      );
      console.log(
        `  ${language}: ${built.name} (${built.values.length})${taken ? `  ← skipped, "${taken.name}" exists` : ""}` +
          (dropped?.length ? `\n      dropped for their count: ${dropped.join(", ")}` : "") +
          (added?.length ? `\n      review added: ${added.join(", ")}` : "") +
          (removed?.length
            ? `\n      review removed: ${removed.map(({ value, reason }) => `${value} (${reason})`).join(", ")}`
            : ""),
      );
      preview.push({
        id: list._id,
        from: list.name,
        fromValues: list.values.map(({ value }) => value),
        taken: taken?.name,
        dropped,
        added,
        removed,
        ...built,
      });
    }
    preview.push(...prepared.skipped.map((skip) => ({ id: list._id, from: list.name, ...skip, skipped: true })));
  }
  const out = option("out") ?? join(tmpdir(), "localize-letter-lists-dry-run.json");
  writeFileSync(out, JSON.stringify(preview, null, 2));
  console.log(`\nDry run: nothing saved. Cost $${cost.toFixed(4)}. Full preview: ${out}`);
};

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => process.exit());
