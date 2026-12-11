import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import NotFound from "../../../client/pages/NotFound";
import { WithSite } from "../../__mocks__/siteFixture";

describe("NotFound", () => {
  it("renders the 404 heading", () => {
    render(
      <WithSite>
        <MemoryRouter>
          <NotFound />
        </MemoryRouter>
      </WithSite>,
    );
    expect(screen.getByText("404 - Page Not Found")).toBeInTheDocument();
  });

  it("renders a link to home", () => {
    render(
      <WithSite>
        <MemoryRouter>
          <NotFound />
        </MemoryRouter>
      </WithSite>,
    );
    const link = screen.getByRole("link", { name: "Go Home" });
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute("href", "/home");
  });
});
