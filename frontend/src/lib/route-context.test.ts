import { describe, expect, it } from "vitest";
import { organizationDestination, routeUiContext, settingsViewFromHash } from "./route-context";

describe("routeUiContext", () => {
  it.each([
    ["/dashboard", "Fleet overview"],
    ["/platform", "Global governance"],
    ["/org/demoworks/events", "Event query"],
    ["/org/demoworks/security", "Security center"],
    ["/org/demoworks/servers/new", "Server registration"],
  ])("maps %s to contextual help", (pathname, helpTitle) => {
    expect(routeUiContext(pathname).helpTitle).toBe(helpTitle);
  });

  it("offers a complementary destination inside the active tenant", () => {
    expect(routeUiContext("/org/demoworks/monitors").helpHref).toBe("/org/demoworks/operations");
    expect(routeUiContext("/org/demoworks/events").helpHref).toBe("/org/demoworks/errors");
  });

  it("does not point contextual help back to the current route", () => {
    for (const pathname of ["/dashboard", "/platform", "/settings", "/org/demoworks", "/org/demoworks/agents", "/org/demoworks/systems", "/org/demoworks/servers"]) {
      expect(routeUiContext(pathname).helpHref).not.toBe(pathname);
    }
  });
});

describe("organizationDestination", () => {
  it("opens security in a new tenant without carrying the old selection", () => {
    expect(organizationDestination("/org/one/security", new URLSearchParams("system=demo"), "two"))
      .toBe("/org/two/security");
  });
});

describe("settingsViewFromHash", () => {
  it("accepts the public settings anchors", () => {
    expect(settingsViewFromHash("#access")).toBe("access");
    expect(settingsViewFromHash("users")).toBe("users");
  });

  it("rejects element ids that are not navigation states", () => {
    expect(settingsViewFromHash("#access-administration-title")).toBeNull();
  });
});

it("preserves task filters and drops resource identity when switching organizations", () => {
  const query = new URLSearchParams("tab=alerts&alert=deliveries&result=DEAD_LETTER&from=2026-01-01&incident=foreign&destination=Previous&deliveryPage=4");
  expect(organizationDestination("/org/xyz/operations", query, "other")).toBe("/org/other/operations?tab=alerts&alert=deliveries&result=DEAD_LETTER&from=2026-01-01");
  expect(organizationDestination("/org/xyz/servers/old", new URLSearchParams("view=list&page=3"), "two")).toBe("/org/two/servers?view=list");
});
