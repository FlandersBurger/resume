import {
  anotherVersionSearch,
  CODE_ALPHABET,
  CODE_LENGTH,
  generateRoomCode,
  insertIndex,
  normalizeRoomCode,
  parseYouTubeId,
  roundRobin,
  songKey,
} from "@utils/karaoke";

describe("parseYouTubeId", () => {
  const id = "dQw4w9WgXcQ";
  it.each([
    `https://www.youtube.com/watch?v=${id}`,
    `https://youtube.com/watch?v=${id}&t=42s&list=PL123`,
    `https://m.youtube.com/watch?v=${id}`,
    `https://music.youtube.com/watch?v=${id}&si=abc`,
    `https://youtu.be/${id}?si=share`,
    `https://www.youtube.com/shorts/${id}`,
    `https://www.youtube.com/embed/${id}`,
    `https://www.youtube.com/live/${id}`,
    `youtube.com/watch?v=${id}`,
    `  ${id}  `,
  ])("reads %s", (link) => {
    expect(parseYouTubeId(link)).toBe(id);
  });

  it.each([
    "",
    "never gonna give you up",
    "https://vimeo.com/123456789",
    "https://www.youtube.com/watch?v=short",
    "https://www.youtube.com/@channel",
    "https://evil.com/watch?v=dQw4w9WgXcQ",
  ])("rejects %p", (link) => {
    expect(parseYouTubeId(link)).toBeNull();
  });
});

describe("room codes", () => {
  it("are six characters with nothing easy to misread", () => {
    for (let i = 0; i < 200; i++) {
      const code = generateRoomCode();
      expect(code).toHaveLength(CODE_LENGTH);
      expect(code).toMatch(/^[A-Z2-9]+$/);
      expect(code).not.toMatch(/[01OIL]/);
    }
    expect(CODE_ALPHABET).not.toMatch(/[01OIL]/);
  });

  it("are cleaned up when typed", () => {
    expect(normalizeRoomCode("abc 234")).toBe("ABC234");
    expect(normalizeRoomCode("ABC-234")).toBe("ABC234");
    expect(normalizeRoomCode("ABC23")).toBeNull();
    expect(normalizeRoomCode("ABC230")).toBeNull();
  });
});

describe("queue order", () => {
  const q = (...clientIds: string[]) => clientIds.map((clientId) => ({ clientId }));
  const ids = (queue: { clientId: string }[]) => queue.map((e) => e.clientId).join("");

  it("first come appends", () => {
    expect(insertIndex(q("a", "a", "b"), "c", "fifo")).toBe(3);
  });

  it("round-robin puts a newcomer before anyone's second song", () => {
    expect(insertIndex(q("a", "b", "a"), "c", "roundRobin")).toBe(2);
    expect(insertIndex(q("a", "a", "a"), "b", "roundRobin")).toBe(1);
  });

  it("round-robin puts a repeat singer's song in their next round", () => {
    expect(insertIndex(q("a", "b", "c", "a"), "b", "roundRobin")).toBe(4);
    expect(insertIndex(q("a", "b"), "a", "roundRobin")).toBe(2);
    expect(insertIndex([], "a", "roundRobin")).toBe(0);
  });

  it("round-robin rebuilds a first-come queue into turns", () => {
    expect(ids(roundRobin(q("a", "a", "a", "b", "b", "c")))).toBe("abcaba");
  });
});

describe("anotherVersionSearch", () => {
  const query = (title: string) => new URL(anotherVersionSearch(title)).searchParams.get("search_query");
  it.each([
    ["Nena - 99 Luftballons (Karaoke Version)", "Nena - 99 Luftballons karaoke"],
    ["Queen - Bohemian Rhapsody [Karaoke Version] | Sing King", "Queen - Bohemian Rhapsody karaoke"],
    ["ABBA - Dancing Queen (Lyrics)", "ABBA - Dancing Queen karaoke"],
    ["Toto - Africa (Live)", "Toto - Africa (Live) karaoke"],
    ["Karaoke", "Karaoke karaoke"],
  ])("searches YouTube for %p as %p", (title, expected) => {
    expect(query(title)).toBe(expected);
  });
});

describe("songKey", () => {
  it("is the same for every upload of one song", () => {
    const key = songKey("Nena - 99 Luftballons (Karaoke Version)");
    expect(key).toBe(songKey("99 Luftballons - Nena | Karaoke Version | KaraFun"));
    expect(key).toBe(songKey("Nena - 99 Luftballons (Two Semitones Down) (Karaoke Version)"));
    expect(key).toBe(songKey("Nena • 99 Luftballons (CC Karaoke / Instrumental)"));
  });

  it("tells different songs apart", () => {
    expect(songKey("Nena - 99 Luftballons (Karaoke Version)")).not.toBe(
      songKey("Nena - Irgendwie, irgendwo, irgendwann (Karaoke Version)"),
    );
  });
});
