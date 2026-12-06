import { isVideoBlurb, newVideoBlurbs } from "@utils/video-blurbs";

describe("isVideoBlurb", () => {
  it.each([
    ["https://www.youtube.com/watch?v=abc", true],
    ["https://youtu.be/abc", true],
    ["https://example.com/cat.jpg", false],
    ["A fun fact", false],
    ["", false],
    [undefined, false],
  ])("%p → %p", (blurb, expected) => {
    expect(isVideoBlurb(blurb)).toBe(expected);
  });
});

describe("newVideoBlurbs", () => {
  const video = "https://youtu.be/abc";
  const stored = [
    { _id: "1", value: "Kept", blurb: video },
    { _id: "2", value: "Plain", blurb: "" },
  ];

  it("lets videos the list already has stay, even with surrounding spaces", () => {
    expect(newVideoBlurbs(stored, [{ _id: "1", value: "Renamed", blurb: ` ${video} ` }])).toEqual([]);
  });

  it("finds a video put on an answer that had none, or swapped for another", () => {
    const added = newVideoBlurbs(stored, [
      { _id: "1", value: "Kept", blurb: "https://youtu.be/other" },
      { _id: "2", value: "Plain", blurb: video },
    ]);
    expect(added.map(({ value }) => value)).toEqual(["Kept", "Plain"]);
  });

  it("finds a video on a new answer, with or without an id", () => {
    const added = newVideoBlurbs(stored, [
      { value: "No id", blurb: video },
      { _id: "9", value: "Unknown id", blurb: video },
    ]);
    expect(added.map(({ value }) => value)).toEqual(["No id", "Unknown id"]);
  });

  it("ignores pictures, text and removed videos", () => {
    expect(
      newVideoBlurbs(stored, [
        { _id: "1", value: "Kept", blurb: "" },
        { _id: "2", value: "Plain", blurb: "https://example.com/cat.jpg" },
        { value: "New", blurb: "Some text" },
      ]),
    ).toEqual([]);
  });
});
