import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { useApp } from "../../../client/context/AppContext";
import KaraokeJoin from "../../../client/pages/karaoke/KaraokeJoin";
import { defaultContextValue } from "../../__mocks__/AppContextMock";

jest.mock("../../../client/context/AppContext", () => ({ useApp: jest.fn() }));
jest.mock("react-helmet-async", () => ({ Helmet: ({ children }: any) => children ?? null }));

const renderStart = () =>
  render(
    <MemoryRouter initialEntries={["/karaoke/join"]}>
      <Routes>
        <Route path="/karaoke/join" element={<KaraokeJoin />} />
        <Route path="/karaoke/:code" element={<p>Guest page</p>} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  (useApp as jest.Mock).mockReturnValue({ ...defaultContextValue, currentUser: null });
});

it("offers both hosting and joining", () => {
  renderStart();
  expect(screen.getByRole("heading", { name: "Host a party" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Open the TV screen" })).toHaveAttribute("href", "/karaoke");
  expect(screen.getByRole("heading", { name: "Join a party" })).toBeInTheDocument();
  expect(screen.getByText(/You'll need to log in/)).toBeInTheDocument();
});

it("joins with a typed code", async () => {
  renderStart();
  const join = screen.getByRole("button", { name: "Join the party" });
  expect(join).toBeDisabled();
  await userEvent.type(screen.getByLabelText("Party code"), "abc-234");
  await userEvent.click(join);
  expect(screen.getByText("Guest page")).toBeInTheDocument();
});

it("links the site owner to song vetting, and nobody else", () => {
  (useApp as jest.Mock).mockReturnValue({ ...defaultContextValue, currentUser: { _id: "u1", username: "me" } });
  const { unmount } = renderStart();
  expect(screen.queryByRole("link", { name: "Vet the song catalog" })).not.toBeInTheDocument();
  unmount();
  (useApp as jest.Mock).mockReturnValue({
    ...defaultContextValue,
    currentUser: { _id: "u1", username: "me", owner: true },
  });
  renderStart();
  expect(screen.getByRole("link", { name: "Vet the song catalog" })).toHaveAttribute("href", "/karaoke/songs");
});
