import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { useApp } from "../../../client/context/AppContext";
import KaraokeSongs from "../../../client/pages/karaoke/KaraokeSongs";
import { getVetSongs, VetPage, vetSong, vetSongs } from "../../../client/services/karaoke";
import { defaultContextValue } from "../../__mocks__/AppContextMock";

jest.mock("../../../client/context/AppContext", () => ({ useApp: jest.fn() }));
jest.mock("../../../client/services/karaoke", () => ({
  ...jest.requireActual("../../../client/services/karaoke"),
  getVetSongs: jest.fn(),
  vetSong: jest.fn(),
  vetSongs: jest.fn(),
}));
jest.mock("react-helmet-async", () => ({ Helmet: ({ children }: any) => children ?? null }));

const song = (videoId: string, title: string) => ({
  videoId,
  title,
  status: "new" as const,
  timesQueued: 3,
  timesPlayed: 1,
  views: 1200,
});

const page = (): VetPage => ({
  songs: [song("aaaaaaaaaaa", "Song A (Karaoke)"), song("bbbbbbbbbbb", "Song B (Karaoke)")],
  total: 2,
  counts: { new: 2, approved: 5, hidden: 1 },
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <KaraokeSongs />
    </MemoryRouter>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  (useApp as jest.Mock).mockReturnValue({ ...defaultContextValue, toast: jest.fn() });
  (getVetSongs as jest.Mock).mockResolvedValue(page());
});

it("lists songs to vet with the counts per tab", async () => {
  renderPage();
  expect(await screen.findByDisplayValue("Song A (Karaoke)")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "To vet (2)" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Approved (5)" })).toBeInTheDocument();
  expect(getVetSongs).toHaveBeenCalledWith("new", "", 0);
});

it("approves a song and takes it off the list", async () => {
  (vetSong as jest.Mock).mockResolvedValue({ ...song("aaaaaaaaaaa", "Song A (Karaoke)"), status: "approved" });
  renderPage();
  const row = (await screen.findByDisplayValue("Song A (Karaoke)")).closest("li")!;
  await userEvent.click(within(row).getByRole("button", { name: /Approve/ }));
  expect(vetSong).toHaveBeenCalledWith("aaaaaaaaaaa", { status: "approved" });
  await waitFor(() => expect(screen.queryByDisplayValue("Song A (Karaoke)")).not.toBeInTheDocument());
  expect(screen.getByRole("link", { name: "Approved (6)" })).toBeInTheDocument();
});

it("saves an edited title on Enter", async () => {
  (vetSong as jest.Mock).mockResolvedValue({ ...song("aaaaaaaaaaa", "Artist - Song A") });
  renderPage();
  const input = await screen.findByDisplayValue("Song A (Karaoke)");
  await userEvent.clear(input);
  await userEvent.type(input, "Artist - Song A{Enter}");
  expect(vetSong).toHaveBeenCalledWith("aaaaaaaaaaa", { title: "Artist - Song A" });
});

it("approves everything shown at once", async () => {
  (vetSongs as jest.Mock).mockResolvedValue({ modified: 2 });
  renderPage();
  await userEvent.click(await screen.findByRole("button", { name: "Approve all 2 shown" }));
  expect(vetSongs).toHaveBeenCalledWith(["aaaaaaaaaaa", "bbbbbbbbbbb"], "approved");
});

it("says so when the server refuses", async () => {
  (getVetSongs as jest.Mock).mockRejectedValue({
    isAxiosError: true,
    response: { data: { message: "Only the site owner can vet songs." } },
  });
  renderPage();
  expect(await screen.findByText("Only the site owner can vet songs.")).toBeInTheDocument();
});
