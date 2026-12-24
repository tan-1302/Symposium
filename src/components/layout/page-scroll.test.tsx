import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { PageScroll } from "@/components/layout/page-scroll";

describe("PageScroll shared scroll region", () => {
  it("renders a single full-height vertical scroll container with data attributes", () => {
    const html = renderToStaticMarkup(
      <PageScroll data-testid="profile-scroll" className="extra-class">
        <p>Content</p>
      </PageScroll>,
    );

    expect(html).toContain('data-scroll-region=""');
    expect(html).toContain('data-testid="profile-scroll"');
    expect(html).toContain("page-scroll");
    expect(html).toContain("h-full min-h-0");
    expect(html).toContain("extra-class");
    expect(html).toContain("<p>Content</p>");
  });

  it("keeps overflow handling owned by the page container rather than the shell", () => {
    const html = renderToStaticMarkup(<PageScroll>Content</PageScroll>);
    // The utility `page-scroll` declares overflow-y: auto and overflow-x:
    // hidden in globals.css; this assertion protects the class contract that
    // Profile/Settings rely on.
    expect(html).toContain("page-scroll");
    expect(html).toContain('tabindex="-1"');
  });
});
