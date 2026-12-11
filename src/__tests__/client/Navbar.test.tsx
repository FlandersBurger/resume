import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { useApp } from "../../client/context/AppContext";
import { Navbar } from "../../client/components/Navbar";
import { defaultContextValue, AppContextValue } from "../__mocks__/AppContextMock";
import { WithSite } from "../__mocks__/siteFixture";

jest.mock("../../client/context/AppContext", () => ({ useApp: jest.fn() }));
jest.mock("../../client/services/firebase", () => ({ firebaseSignOut: jest.fn() }));

const mockUseApp = useApp as jest.MockedFunction<typeof useApp>;

function renderNavbar(overrides: Partial<AppContextValue> = {}) {
  mockUseApp.mockReturnValue({ ...defaultContextValue, ...overrides });
  return render(
    <WithSite>
      <MemoryRouter>
        <Navbar />
      </MemoryRouter>
    </WithSite>,
  );
}

describe("Navbar", () => {
  it("renders the brand link", () => {
    renderNavbar();
    expect(screen.getByText("Resume")).toBeInTheDocument();
  });

  it("renders navigation links", () => {
    renderNavbar();
    expect(screen.getAllByText("Experience")[0]).toBeInTheDocument();
    expect(screen.getAllByText("Skills")[0]).toBeInTheDocument();
  });

  it("shows Login link when no user is logged in", () => {
    renderNavbar({ currentUser: null, loginLoading: false });
    expect(screen.getAllByText("Login")[0]).toBeInTheDocument();
  });

  it("shows a spinner when loginLoading is true", () => {
    renderNavbar({ currentUser: null, loginLoading: true });
    // spinner replaces "Login" text
    expect(screen.queryByText("Login")).not.toBeInTheDocument();
    expect(document.querySelector(".fa-spinner")).toBeInTheDocument();
  });

  it("shows profile dropdown when a user is logged in", () => {
    renderNavbar({
      currentUser: { _id: "1", username: "alice", displayName: "Alice" },
    });
    expect(screen.getAllByText("Profile")[0]).toBeInTheDocument();
    expect(screen.getAllByText("Logout")[0]).toBeInTheDocument();
  });

  it("links admins to the Ten Things landing page; sub-pages live in its tabs", () => {
    renderNavbar({
      currentUser: { _id: "1", username: "alice", admin: true },
      isAdmin: true,
    });
    expect(screen.getAllByText("Ten Things")[0].closest("a")).toHaveAttribute("href", "/tenthings");
    expect(screen.queryByText("Sass")).not.toBeInTheDocument();
  });

  it("shows Ten Things link for non-admin users", () => {
    renderNavbar({ currentUser: null });
    expect(screen.getAllByText("Ten Things")[0]).toBeInTheDocument();
  });

  it("shows Contact link (not dropdown) when not logged in", () => {
    renderNavbar({ currentUser: null });
    // Without a user the Contact link is a plain <li>, not a dropdown
    const contactLinks = screen.getAllByText("Contact");
    expect(contactLinks.length).toBeGreaterThan(0);
  });

  it("calls openLogin when Login is clicked", async () => {
    const openLogin = jest.fn();
    renderNavbar({ currentUser: null, loginLoading: false, openLogin });
    screen.getAllByText("Login")[0].click();
    expect(openLogin).toHaveBeenCalledTimes(1);
  });
});
