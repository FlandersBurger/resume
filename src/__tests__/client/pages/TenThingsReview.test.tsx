import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter } from "react-router-dom";
import { useApp } from "../../../client/context/AppContext";
import TenThingsReview from "../../../client/pages/TenThingsReview";
import * as service from "../../../client/services/tenthings";
import { defaultContextValue } from "../../__mocks__/AppContextMock";

jest.mock("../../../client/context/AppContext", () => ({ useApp: jest.fn() }));
jest.mock("../../../client/services/tenthings");
jest.mock("../../../client/hooks/useTenThingsReference", () => ({
  useTenThingsReference: () => ({
    categoryOptions: [],
    languageOptions: [{ code: "ID", name: "Indonesian", native: "Bahasa Indonesia" }],
  }),
}));
jest.mock("../../../client/pages/tenthings/ListEditorDrawer", () => ({ ListEditorDrawer: () => null }));

const mocked = service as jest.Mocked<typeof service>;
const toast = jest.fn();

const item = (value: string, extra: object = {}) => ({ value, reason: `why ${value}`, source: "", ...extra });
const none = {
  add: [],
  remove: [],
  fix: [],
  blurbs: [],
  name: null,
  description: null,
  source: null,
  categories: null,
  difficulty: null,
  frequency: null,
  note: "",
};
const list = (_id: string, name: string, language: string) => ({
  _id,
  name,
  language,
  categories: ["food"],
  frequency: 0,
  values: Array.from({ length: 10 }, (_, i) => ({ _id: `v${i}`, value: `Answer ${i}`, blurb: "" })),
});
const soto = {
  _id: "r1",
  reason: "Changes frequently",
  list: list("l1", "Soto daerah", "ID"),
  english: { name: "Regional soups", description: "" },
  suggestions: {
    ...none,
    add: [item("Soto Madura", { blurb: "Dari Madura" }), item("Soto Palsu", { blurb: "" })],
    remove: [item("Answer 1")],
    frequency: { to: 2, reason: "soups don't change" },
  },
  checks: [
    { key: "add:Soto Madura", english: "A beef soup from Madura", verdict: "agree", reason: "well known" },
    { key: "add:Soto Palsu", english: "Fake soup", verdict: "disagree", reason: "doesn't exist" },
    { key: "remove:Answer 1", english: "Not a soup", verdict: "agree", reason: "it's a drink" },
  ],
  cost: 0.07,
  date: "",
};
const frites = { ...soto, _id: "r2", list: list("l2", "Frites", "EN"), english: undefined, checks: undefined };

const open = (reviews: object[], path = "/tenthings-review") => {
  mocked.getReviews.mockResolvedValue({ reviews, due: 7 } as any);
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[path]}>
        <TenThingsReview />
      </MemoryRouter>
    </HelmetProvider>,
  );
};

beforeEach(() => {
  jest.resetAllMocks();
  (useApp as jest.Mock).mockReturnValue({ ...defaultContextValue, isAdmin: true, toast });
  mocked.getClaudeEnabled.mockResolvedValue(true);
  mocked.getList.mockImplementation(async (id) => ({ l1: soto.list, l2: frites.list })[id] as any);
});

describe("TenThingsReview", () => {
  it("shows it is loading until the reviews arrive", async () => {
    open([soto]);
    expect(screen.getByRole("status")).toHaveTextContent("Loading the reviews…");
    expect(await screen.findByText("“Regional soups”")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("explains a list in a language the owner doesn't read, ticking only what was confirmed", async () => {
    open([soto]);
    expect(await screen.findByText("“Regional soups”")).toBeInTheDocument();
    expect(screen.getByText("1 to review, 7 more due for a refresh")).toBeInTheDocument();
    expect(screen.getByText(/2 of 3 confirmed/)).toBeInTheDocument();
    expect(screen.getByLabelText(/A beef soup from Madura/)).toBeChecked();
    expect(screen.getByLabelText(/Fake soup/)).not.toBeChecked();
    // Removals are never ticked, even confirmed; a setting needs no language.
    expect(screen.getByLabelText(/Not a soup/)).not.toBeChecked();
    expect(screen.getByLabelText(/Rarely changes/)).toBeChecked();
    expect(screen.getAllByText("look up")[0]).toHaveAttribute("href", expect.stringContaining("Soto%20Madura"));
  });

  it("ticks nothing that takes the language when the second opinion failed", async () => {
    open([{ ...soto, english: undefined, checks: [], error: "No second opinion: overloaded" }]);
    expect(await screen.findByText("No second opinion: overloaded")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply 1 change" })).toBeInTheDocument();
  });

  it("saves only the picked fields, closes the review and moves on", async () => {
    open([soto, frites]);
    fireEvent.click(await screen.findByRole("button", { name: "Apply 2 changes" }));
    await waitFor(() => expect(mocked.closeReview).toHaveBeenCalledWith("r1", "applied"));
    expect(mocked.updateListFields).toHaveBeenCalledWith("l1", {
      values: [...soto.list.values, { value: "Soto Madura", blurb: "Dari Madura" }],
      frequency: 2,
    });
    expect(await screen.findByRole("heading", { name: "Frites" })).toBeInTheDocument();
    expect(screen.getByLabelText(/Soto Palsu/)).toBeChecked();
    expect(screen.queryByText("look up")).not.toBeInTheDocument();
  });

  it("doesn't add an answer the list got meanwhile", async () => {
    mocked.getList.mockResolvedValue({
      ...soto.list,
      values: [...soto.list.values, { value: "soto madura" }],
    } as any);
    open([soto]);
    fireEvent.click(await screen.findByRole("button", { name: "Apply 2 changes" }));
    await waitFor(() => expect(mocked.updateListFields).toHaveBeenCalledWith("l1", { frequency: 2 }));
  });

  it("says so when a description is left out for giving away an answer", async () => {
    open([{ ...soto, suggestions: { ...none, description: { to: "Like Answer 1", reason: "" } }, checks: [] }]);
    fireEvent.click(await screen.findByLabelText(/Like Answer 1/));
    fireEvent.click(screen.getByRole("button", { name: "Apply 1 change" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining("gives away an answer")));
    expect(mocked.updateListFields).not.toHaveBeenCalled();
  });

  it("keeps the review when the list can't be saved", async () => {
    mocked.updateListFields.mockRejectedValue({
      response: { data: { error: "A list must have at least 10 values." } },
    });
    open([soto]);
    fireEvent.click(await screen.findByRole("button", { name: "Apply 2 changes" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("A list must have at least 10 values."));
    expect(mocked.closeReview).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Apply 2 changes" })).toBeEnabled();
  });

  it("leaves a list another admin handled meanwhile alone", async () => {
    open([soto, frites]);
    const apply = await screen.findByRole("button", { name: "Apply 2 changes" });
    mocked.getReviews.mockResolvedValue({ reviews: [frites], due: 7 } as any);
    fireEvent.click(apply);
    expect(await screen.findByRole("heading", { name: "Frites" })).toBeInTheDocument();
    expect(toast).toHaveBeenCalledWith("Another admin already reviewed this list.");
    expect(mocked.updateListFields).not.toHaveBeenCalled();
    expect(mocked.closeReview).not.toHaveBeenCalled();
  });

  it("hides everything that costs money from admins who can't vet", async () => {
    mocked.getClaudeEnabled.mockResolvedValue(false);
    open([soto]);
    expect(await screen.findByRole("button", { name: "Apply 2 changes" })).toBeInTheDocument();
    expect(screen.queryByText("Vet again")).not.toBeInTheDocument();
    expect(screen.queryByText("Vet the next one")).not.toBeInTheDocument();
  });

  it("opens the review a link points at, and can keep the list as it is", async () => {
    open([soto, frites], "/tenthings-review?review=r2");
    expect(await screen.findByRole("heading", { name: "Frites" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Keep as is" }));
    await waitFor(() => expect(mocked.closeReview).toHaveBeenCalledWith("r2", "dismissed"));
    expect(mocked.updateListFields).not.toHaveBeenCalled();
    expect(await screen.findByRole("heading", { name: "Soto daerah" })).toBeInTheDocument();
  });
});
