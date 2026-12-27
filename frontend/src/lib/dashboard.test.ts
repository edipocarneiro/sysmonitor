import { describe, expect, it } from "vitest";
import { aggregateCoverage } from "./dashboard";
import type { DashboardSummary } from "./monitoring";

const base: DashboardSummary = { generatedAt: "", organizations: [], topIssues: [], topMonitors: [], topIncidents: [] };

describe("aggregateCoverage", () => {
  it("does not interpret missing coverage as current health", () => {
    expect(aggregateCoverage(base).state).toBe("NO_DATA");
  });

  it("requires every configured source to be fresh", () => {
    const summary: DashboardSummary = { ...base, organizations: [
      organization("a", { total: 2, fresh: 2, stale: 0, missing: 0, state: "CURRENT" }),
      organization("b", { total: 1, fresh: 0, stale: 1, missing: 0, state: "STALE" }),
    ] };
    expect(aggregateCoverage(summary)).toMatchObject({ total: 3, fresh: 2, stale: 1, state: "PARTIAL" });
  });
});

function organization(id: string, signalCoverage: DashboardSummary["organizations"][number]["signalCoverage"]): DashboardSummary["organizations"][number] {
  return { id, slug: id, displayName: id, systems: 0, servers: 0, openIssues: 0,
    openIncidents: 0, retainedOccurrences: 0, monitorsTotal: 0, monitorsDown: 0,
    monitorsDegraded: 0, signalCoverage };
}
