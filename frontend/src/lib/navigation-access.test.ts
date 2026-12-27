import { describe, expect, it } from "vitest";
import { hasAdministrationAccess, hasConsolidatedView, preferredHome } from "./navigation-access";

const viewer = { slug: "demoworks", role: "VIEWER" as const };
const admin = { slug: "northwind", role: "ADMIN" as const };

describe("navigation access", () => {
  it("shows the consolidated view only with more than one linked organization", () => {
    expect(hasConsolidatedView([])).toBe(false);
    expect(hasConsolidatedView([viewer])).toBe(false);
    expect(hasConsolidatedView([viewer, admin])).toBe(true);
  });

  it("limits account administration to tenant or platform administrators", () => {
    expect(hasAdministrationAccess(false, [viewer])).toBe(false);
    expect(hasAdministrationAccess(false, [admin])).toBe(true);
    expect(hasAdministrationAccess(true, [])).toBe(true);
  });

  it("sends a single-organization account directly to its tenant", () => {
    expect(preferredHome([viewer], true)).toBe("/org/demoworks");
    expect(preferredHome([viewer, admin], false)).toBe("/dashboard");
    expect(preferredHome([], true)).toBe("/platform");
  });
});
