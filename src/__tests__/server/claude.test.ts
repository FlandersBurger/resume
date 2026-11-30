const stream = jest.fn();
jest.mock("@anthropic-ai/sdk", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({ beta: { messages: { stream } } })),
}));

import { checkTranslatable, checkVet, costOf, needsSearch, translateList, vetList } from "@root/connections/claude";

const list = {
  name: "Dragon Prince characters",
  language: "EN",
  categories: ["television"],
  difficulty: 0,
  values: [
    { value: "Rayla", blurb: "x".repeat(500) },
    { value: "Callum", blurb: "" },
  ],
};
const valid = ["television", "movies"];
const results = { add: [], remove: [], fix: [], blurbs: [], note: "fine" };
const usage = (extra: object = {}) => ({ input_tokens: 1000, output_tokens: 100, ...extra });

const reply = (message: object) => ({ finalMessage: () => Promise.resolve({ usage: usage(), ...message }) });
const submit = { type: "tool_use", id: "t1", name: "submit_vet", input: results };

beforeEach(() => stream.mockReset());

describe("vetList", () => {
  it("returns the submitted results and the cost", async () => {
    stream.mockReturnValueOnce(reply({ stop_reason: "tool_use", content: [submit] }));

    const result = await vetList(list, valid, "add the leads");

    expect(result.suggestions).toEqual(results);
    expect(result.cost).toBeCloseTo(1000 * 0.1e-6 + 100 * 0.5e-6, 9);
    const params = stream.mock.calls[0][0];
    expect(params.model).toBe("claude-haiku-5-5");
    expect(params.fallbacks).toBeUndefined();
    expect(params.output_config).toEqual({ effort: "low" });
    expect(params.cache_control).toEqual({ type: "ephemeral" });
    expect(params.tools[0]).toMatchObject({ type: "web_search_20250305", max_uses: 2 });
    const submitTool = params.tools[1];
    expect(submitTool.strict).toBe(true);
    expect(submitTool.input_schema.properties.categories.anyOf[0].properties.to.items.enum).toEqual(valid);

    const prompt = params.messages[0].content;
    expect(prompt).toContain("Difficulty: Easy");
    expect(prompt).toContain("How often the answers change: not set");
    expect(prompt).toContain("- Callum | (no blurb)");
    expect(prompt).toContain(`- Rayla | ${"x".repeat(160)}…`);
    expect(prompt).toContain("Allowed categories: television, movies");
    expect(prompt).toContain("The editor also asks: add the leads");
  });

  it("leaves web search out when the answers rarely change", async () => {
    stream.mockReturnValueOnce(reply({ stop_reason: "tool_use", content: [submit] }));

    await vetList({ ...list, frequency: 2 }, valid);

    expect(stream.mock.calls[0][0].tools.map((tool: { name: string }) => tool.name)).toEqual(["submit_vet"]);
  });

  it("resumes a paused search turn", async () => {
    const paused = [{ type: "server_tool_use", id: "s1", name: "web_search", input: { query: "x" } }];
    stream
      .mockReturnValueOnce(reply({ stop_reason: "pause_turn", content: paused }))
      .mockReturnValueOnce(reply({ stop_reason: "tool_use", content: [submit] }));

    await vetList(list, valid);

    const resumed = stream.mock.calls[1][0].messages;
    expect(resumed).toHaveLength(2);
    expect(resumed[1]).toEqual({ role: "assistant", content: paused });
  });

  it("nudges once when Claude answers in text, then gives up", async () => {
    stream.mockReturnValue(reply({ stop_reason: "end_turn", content: [{ type: "text", text: "Looks fine" }] }));
    await expect(vetList(list, valid)).rejects.toThrow("didn't return any results");
    expect(stream).toHaveBeenCalledTimes(2);
    expect(stream.mock.calls[1][0].messages.at(-1)).toEqual({
      role: "user",
      content: "Call submit_vet with your results.",
    });
  });

  it("reports a refusal", async () => {
    stream.mockReturnValueOnce(reply({ stop_reason: "refusal", content: [] }));
    await expect(vetList(list, valid)).rejects.toThrow("declined");
  });
});

describe("needsSearch", () => {
  it.each([
    [undefined, "", true],
    [0, "", true],
    [1, "", true],
    [2, "", false],
    [3, "", false],
    [3, "check the latest season", true],
    [3, "Search for missing ones", true],
    [3, "add new blurbs", false],
  ])("frequency %p with request %p → %p", (frequency, instruction, expected) => {
    expect(needsSearch({ ...list, frequency }, instruction)).toBe(expected);
  });
});

describe("costOf", () => {
  it("counts cache and web searches", () => {
    expect(
      costOf(
        usage({
          cache_read_input_tokens: 10_000,
          cache_creation_input_tokens: 1000,
          server_tool_use: { web_search_requests: 3 },
        }) as any,
      ),
    ).toBeCloseTo(0.0001 + 0.00005 + 0.0001 + 0.000125 + 0.03, 7);
  });
});

describe("translating", () => {
  const toTranslate = {
    name: "Planets",
    language: "EN",
    categories: ["science"],
    values: [
      { value: "Mars", blurb: "https://example.com/mars.jpg" },
      { value: "Venus", blurb: "Hottest planet." },
      { value: "Earth" },
    ],
  };
  const entry = (language: string) => ({
    language,
    skip: false,
    reason: "",
    name: `Planets ${language}`,
    description: "",
    values: [],
  });
  const translated = (languages: string[]) =>
    reply({
      stop_reason: "tool_use",
      content: [
        { type: "tool_use", id: "t", name: "submit_translation", input: { translations: languages.map(entry) } },
      ],
    });

  it("asks whether a List can be translated, hiding links", async () => {
    stream.mockReturnValueOnce(
      reply({
        stop_reason: "tool_use",
        content: [
          { type: "tool_use", id: "t", name: "submit_check", input: { translatable: false, reason: "lyrics" } },
        ],
      }),
    );

    const result = await checkTranslatable(toTranslate);

    expect(result).toMatchObject({ translatable: false, reason: "lyrics" });
    const prompt = stream.mock.calls[0][0].messages[0].content[0].text;
    // Answers go as JSON, so a short blurb can't be read as part of its answer.
    const answers = JSON.parse(prompt.slice(prompt.indexOf("[")));
    expect(answers).toEqual([
      { index: 0, value: "Mars", blurb: null },
      { index: 1, value: "Venus", blurb: "Hottest planet." },
      { index: 2, value: "Earth", blurb: "" },
    ]);
    expect(prompt).not.toContain("example.com");
  });

  it("translates a few languages per request and adds up the cost", async () => {
    stream
      .mockReturnValueOnce(translated(["DE", "ES", "FR", "NL"]))
      .mockReturnValueOnce(translated(["PT", "RU", "IT"]));

    const result = await translateList(toTranslate, ["DE", "ES", "FR", "NL", "PT", "RU"]);

    expect(stream).toHaveBeenCalledTimes(2);
    const [first, second] = stream.mock.calls.map(([params]) => params);
    // The same tool in every request, so they share a cache.
    expect(first.tools).toEqual(second.tools);
    expect(first.tools[0].input_schema.properties.translations.items.properties.language.enum).toEqual([
      "DE",
      "ES",
      "FR",
      "NL",
      "PT",
      "RU",
    ]);
    expect(first.model).toBe("claude-haiku-5-5");
    expect(second.messages[0].content[1].text).toBe("Translate it into: PT, RU");
    expect(first.messages[0].content[0].cache_control).toEqual({ type: "ephemeral" });
    // Answers that collide are merged by buildTranslatedList, so they're no reason to skip a language.
    expect(first.system).toContain("Answers becoming the same word is never a reason to skip.");
    // A language that wasn't asked for is dropped.
    expect(result.translations.map(({ language }) => language)).toEqual(["DE", "ES", "FR", "NL", "PT", "RU"]);
    expect(result.cost).toBeCloseTo(2 * (1000 * 0.1e-6 + 100 * 0.5e-6), 9);
  });

  it("nudges once when Claude answers without the tool, then gives up", async () => {
    stream
      .mockReturnValueOnce(reply({ stop_reason: "end_turn", content: [{ type: "text", text: "Sure!" }] }))
      .mockReturnValueOnce(reply({ stop_reason: "end_turn", content: [{ type: "text", text: "Done." }] }));

    await expect(translateList(toTranslate, ["NL"])).rejects.toThrow("didn't return any results");
    expect(stream.mock.calls[1][0].messages.at(-1).content).toBe("Call submit_translation with your results.");
  });

  it("redoes with a lookup only the languages Haiku was mostly guessing at", async () => {
    const rated = (language: string, confidence: string[]) => ({
      ...entry(language),
      values: confidence.map((c, index) => ({ index, value: `${language} ${index}`, blurb: "", confidence: c })),
    });
    stream
      .mockReturnValueOnce(
        reply({
          stop_reason: "tool_use",
          content: [
            {
              type: "tool_use",
              id: "t",
              name: "submit_translation",
              input: {
                translations: [
                  rated("DE", ["high", "medium", "low"]),
                  rated("NL", ["low", "low", "medium"]),
                  rated("FR", ["medium", "medium", "medium"]),
                ],
              },
            },
          ],
        }),
      )
      .mockReturnValueOnce(translated(["NL"]));

    const result = await translateList(toTranslate, ["DE", "NL", "FR"]);

    expect(stream).toHaveBeenCalledTimes(2);
    const [first, second] = stream.mock.calls.map(([params]) => params);
    expect(first.model).toBe("claude-haiku-5-5");
    expect(second.model).toBe("claude-sonnet-5-5");
    expect(second.messages[0].content[1].text).toBe("Translate it into: NL");
    expect(result.lookedUp).toEqual(["NL"]);
    expect(result.translations.map(({ language }) => language)).toEqual(["DE", "FR", "NL"]);
    expect(result.translations.find(({ language }) => language === "NL")?.values).toEqual([]);
  });

  it("looks up official names with Claude Sonnet 5.5 and web search, resuming paused turns", async () => {
    stream
      .mockReturnValueOnce(reply({ stop_reason: "pause_turn", content: [{ type: "text", text: "Searching" }] }))
      .mockReturnValueOnce(translated(["NL"]));

    const result = await translateList(toTranslate, ["NL"], { lookup: true });

    expect(result.translations).toHaveLength(1);
    const [first, second] = stream.mock.calls.map(([params]) => params);
    expect(first.model).toBe("claude-sonnet-5-5");
    expect(result.lookedUp).toEqual(["NL"]);
    expect(first.tools[0]).toMatchObject({ type: "web_search_20260209", name: "web_search" });
    expect(first.fallbacks).toBe("default");
    expect(first.betas).toEqual(["server-side-fallback-2026-07-01"]);
    expect(first.system).toContain("official names in each language");
    // A paused turn resumes without a nudge.
    expect(second.messages.at(-1)).toEqual({ role: "assistant", content: [{ type: "text", text: "Searching" }] });
    // Sonnet rates: $2 in, $10 out per million.
    expect(result.cost).toBeCloseTo(2 * (1000 * 2e-6 + 100 * 10e-6), 9);
  });

  it("throws on a refusal", async () => {
    stream.mockReturnValueOnce(reply({ stop_reason: "refusal", content: [] }));
    await expect(translateList(toTranslate, ["NL"])).rejects.toThrow("declined");
  });
});

describe("checkVet", () => {
  const checks = (...items: object[]) =>
    reply({
      stop_reason: "tool_use",
      content: [
        { type: "tool_use", id: "t1", name: "submit_checks", input: { name: "Soups", description: "", checks: items } },
      ],
    });
  const suggestions = [
    { key: "add:Soto", text: "Add the answer: Soto." },
    { key: "blurbs:Rawon", text: "Give the answer Rawon the blurb: Hitam" },
  ];

  it("matches each verdict to its suggestion, ignoring ids that aren't one", async () => {
    const check = { english: "A soup", verdict: "agree", reason: "known" };
    stream.mockReturnValueOnce(checks({ id: 1, ...check }, { id: 9, ...check }));
    const result = await checkVet({ ...list, language: "ID" }, suggestions);
    expect(result.english).toEqual({ name: "Soups", description: "" });
    expect(result.checks).toEqual([{ key: "blurbs:Rawon", ...check }]);
    expect(result.cost).toBeGreaterThan(0);
  });

  it("searches only when answers that can go out of date come or go", async () => {
    stream.mockImplementation(() => checks());
    const searched = async (frequency: number, items: typeof suggestions) => {
      await checkVet({ ...list, frequency }, items);
      return stream.mock.lastCall[0].tools.length > 1;
    };
    expect(await searched(0, suggestions)).toBe(true);
    expect(await searched(0, suggestions.slice(1))).toBe(false);
    expect(await searched(3, suggestions)).toBe(false);
  });
});
