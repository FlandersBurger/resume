import { render, screen } from "@testing-library/react";
import { useText } from "../../../client/services/site";
import { WithSite } from "../../__mocks__/siteFixture";

function Show({ k, values }: { k: string; values?: Record<string, string | number> }) {
  const t = useText();
  return <span data-testid="out">{t(k, values)}</span>;
}

describe("useText", () => {
  it("returns the Uplink text for a key", () => {
    render(<Show k="nav.brand" />, { wrapper: WithSite });
    expect(screen.getByTestId("out")).toHaveTextContent("Resume");
  });

  it("fills {name} placeholders", () => {
    render(<Show k="nav.chat_unread" values={{ count: 3 }} />, { wrapper: WithSite });
    expect(screen.getByTestId("out")).toHaveTextContent("Chat (3 unread)");
  });

  it("renders nothing for a key Uplink doesn't have", () => {
    render(<Show k="nope.missing" />, { wrapper: WithSite });
    expect(screen.getByTestId("out")).toBeEmptyDOMElement();
  });
});
