import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { CollapsiblePanel } from "@/features/observations/components/workspace-sections";

describe("CollapsiblePanel accessibility", () => {
  it("marks collapsed content inert and aria-hidden so keyboard focus cannot enter", () => {
    const html = renderToStaticMarkup(
      <CollapsiblePanel title="Workspace details" defaultOpen={false}>
        <button type="button">Hidden action</button>
      </CollapsiblePanel>,
    );
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("inert");
    expect(html).toContain('aria-controls="');
    expect(html).toContain("Hidden action");
  });

  it("keeps expanded content accessible with matching aria attributes", () => {
    const html = renderToStaticMarkup(
      <CollapsiblePanel title="Workspace details" defaultOpen>
        <button type="button">Visible action</button>
      </CollapsiblePanel>,
    );
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('data-collapsed="false"');
    expect(html).not.toContain("inert");
  });
});
