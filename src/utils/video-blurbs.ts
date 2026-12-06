/** A blurb the game shows as a YouTube video (the same test as getBlurbType). */
export const isVideoBlurb = (blurb?: string | null) => !!blurb && /youtu/i.test(blurb);

interface BlurbedValue {
  _id?: unknown;
  value?: string;
  blurb?: string | null;
}

/** The answers in `incoming` that bring a video `stored` didn't have: new answers with one, or a changed one. */
export const newVideoBlurbs = <V extends BlurbedValue>(stored: BlurbedValue[], incoming: V[]): V[] => {
  const before = new Map(stored.filter(({ _id }) => _id).map(({ _id, blurb }) => [String(_id), blurb?.trim() ?? ""]));
  return incoming.filter(
    ({ _id, blurb }) => isVideoBlurb(blurb) && (!_id || before.get(String(_id)) !== blurb!.trim()),
  );
};
