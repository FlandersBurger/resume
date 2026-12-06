import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { useApp } from "../../../client/context/AppContext";
import KaraokeGuest from "../../../client/pages/karaoke/KaraokeGuest";
import { addSong, getRoom, KaraokeRoom, removeSong, searchSongs } from "../../../client/services/karaoke";
import { defaultContextValue } from "../../__mocks__/AppContextMock";

jest.mock("../../../client/context/AppContext", () => ({ useApp: jest.fn() }));
jest.mock("../../../client/services/karaoke", () => ({
  ...jest.requireActual("../../../client/services/karaoke"),
  getRoom: jest.fn(),
  addSong: jest.fn(),
  removeSong: jest.fn(),
  searchSongs: jest.fn(),
}));
jest.mock("../../../client/hooks/useWebSocket", () => ({ useWebSocket: jest.fn(), WS_OPEN: "$open" }));
jest.mock("react-helmet-async", () => ({ Helmet: ({ children }: any) => children ?? null }));

const ME = "my-client-id-0001";
const toast = jest.fn();

const entry = (id: string, singer: string, clientId: string, title = `${singer}'s song`) => ({
  _id: id,
  videoId: "dQw4w9WgXcQ",
  title,
  singer,
  clientId,
  addedAt: "2026-12-06T20:00:00Z",
});

const room = (overrides: Partial<KaraokeRoom> = {}): KaraokeRoom => ({
  code: "ABC234",
  active: true,
  settings: {
    order: "fifo",
    interludeSeconds: 15,
    tts: false,
    guestsEditOwn: true,
    guestsControlAll: false,
    maxPerSinger: 0,
  },
  phase: "playing",
  pausedPhase: null,
  current: entry("c1", "Zoe", "zoe-client-0001", "Dancing Queen"),
  interludeEndsAt: null,
  startedAt: "2026-12-06T20:00:00Z",
  pausedAt: null,
  queue: [entry("q1", "Bob", "bob-client-0001"), entry("q2", "Ann", ME)],
  played: [],
  now: new Date().toISOString(),
  isHost: false,
  ...overrides,
});

const renderGuest = () =>
  render(
    <MemoryRouter initialEntries={["/karaoke/abc234"]}>
      <Routes>
        <Route path="/karaoke/:code" element={<KaraokeGuest />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  (useApp as jest.Mock).mockReturnValue({ ...defaultContextValue, toast });
  (searchSongs as jest.Mock).mockResolvedValue([]);
  (getRoom as jest.Mock).mockResolvedValue(room());
});

it("asks for a name first, then remembers it", async () => {
  renderGuest();
  await userEvent.type(await screen.findByPlaceholderText("Your name"), "Ann");
  await userEvent.click(screen.getByRole("button", { name: "Join" }));
  expect(await screen.findByText("Dancing Queen")).toBeInTheDocument();
  expect(localStorage.getItem("karaoke.name")).toBe("Ann");
  expect(getRoom).toHaveBeenCalledWith("ABC234");
});

it("shows the queue and lets me remove only my own songs", async () => {
  localStorage.setItem("karaoke.name", "Ann");
  localStorage.setItem("karaoke.clientId", ME);
  (removeSong as jest.Mock).mockResolvedValue(room({ queue: [entry("q1", "Bob", "bob-client-0001")] }));
  renderGuest();

  const bob = (await screen.findByText("Bob's song")).closest("li")!;
  const ann = screen.getByText("Ann's song").closest("li")!;
  expect(within(bob).queryByLabelText("Remove")).toBeNull();
  await userEvent.click(within(ann).getByLabelText("Remove"));
  expect(removeSong).toHaveBeenCalledWith("ABC234", "q2", ME);
  await waitFor(() => expect(screen.queryByText("Ann's song")).toBeNull());
});

it("adds a pasted YouTube link under my name", async () => {
  localStorage.setItem("karaoke.name", "Ann");
  localStorage.setItem("karaoke.clientId", ME);
  (addSong as jest.Mock).mockResolvedValue(room());
  renderGuest();

  await userEvent.type(await screen.findByLabelText("YouTube link or search"), "https://youtu.be/dQw4w9WgXcQ");
  await userEvent.click(screen.getByRole("button", { name: "Add" }));
  expect(addSong).toHaveBeenCalledWith("ABC234", { url: "dQw4w9WgXcQ", singer: "Ann", clientId: ME });
  expect(toast).toHaveBeenCalledWith("Added to the queue");
});

it("offers another version when YouTube won't play the link outside youtube.com", async () => {
  localStorage.setItem("karaoke.name", "Ann");
  (addSong as jest.Mock).mockRejectedValue(
    Object.assign(new Error("422"), {
      isAxiosError: true,
      response: {
        status: 422,
        data: { message: "nope", reason: "notEmbeddable", title: "Nena - 99 Luftballons (Karaoke Version)" },
      },
    }),
  );
  renderGuest();
  await userEvent.type(await screen.findByLabelText("YouTube link or search"), "https://youtu.be/WtOVV4Wk74E");
  await userEvent.click(screen.getByRole("button", { name: "Add" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Nena - 99 Luftballons (Karaoke Version)");
  expect(screen.getByRole("link", { name: "Find another version" })).toHaveAttribute(
    "href",
    expect.stringContaining("search_query=Nena%20-%2099%20Luftballons%20karaoke"),
  );
  expect(toast).not.toHaveBeenCalled();
});

it("offers songs sung before when the text isn't a link", async () => {
  localStorage.setItem("karaoke.name", "Ann");
  (searchSongs as jest.Mock).mockResolvedValue([
    { videoId: "aaaaaaaaaaa", title: "Queen - Bohemian Rhapsody", timesPlayed: 3, timesQueued: 4 },
  ]);
  renderGuest();
  await userEvent.type(await screen.findByLabelText("YouTube link or search"), "queen");
  expect(await screen.findByText("Queen - Bohemian Rhapsody")).toBeInTheDocument();
  await waitFor(() => expect(searchSongs).toHaveBeenLastCalledWith("queen"));
  expect(screen.getByRole("link", { name: "Find it on YouTube" })).toHaveAttribute(
    "href",
    expect.stringContaining("search_query=queen%20karaoke"),
  );
});

it("says when the party is over", async () => {
  localStorage.setItem("karaoke.name", "Ann");
  (getRoom as jest.Mock).mockRejectedValue(
    Object.assign(new Error("nope"), { isAxiosError: true, response: { status: 404 } }),
  );
  renderGuest();
  expect(await screen.findByText(/This party has ended/)).toBeInTheDocument();
});
