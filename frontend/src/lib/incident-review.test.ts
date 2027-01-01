import { describe, expect, test } from "vitest";
import type { DashboardSummary } from "./monitoring";
import {
  currentState,
  duration,
  incidentLinks,
  reviewOptions,
  reviewQuery,
  type Problem,
} from "./incident-review";

const summary: DashboardSummary = {
  generatedAt: "2026-12-12T00:00:00Z",
  topIncidents: [],
  topMonitors: [],
  topIssues: [],
  organizations: [
    {
      id: "1",
      slug: "one",
      displayName: "One",
      systems: 2,
      servers: 1,
      monitorsTotal: 3,
      openIncidents: 0,
      openIssues: 0,
      monitorsDown: 0,
      monitorsDegraded: 0,
      retainedOccurrences: 0,
      signalCoverage: { total: 3, fresh: 3, stale: 0, missing: 0, state: "CURRENT" },
    },
  ],
  review: {
    from: "2026-12-11T00:00:00Z",
    to: "2026-12-12T00:00:00Z",
    total: 12,
    active: 0,
    critical: 10,
    errors: 2,
    activeCritical: 0,
    longestCriticalMs: 16336,
    groupCount: 7,
    page: 0,
    pageSize: 5,
    problems: [],
  },
};

describe("incident overview", () => {
  test("uses active severity only for the current state", () => {
    expect(currentState(summary, false)).toMatchObject({ title: "No active incidents", tone: "ok" });
    const other = { ...summary, review: { ...summary.review!, active: 3, activeCritical: 1 } };
    expect(currentState(other, false)).toMatchObject({
      title: "3 active incidents · 1 critical",
      tone: "urgent",
    });
    expect(currentState(other, true).title).toBe("Out-of-date summary");
  });
  test("dos not infer health from silence or add errors and monitors to incidents", () => {
    const org = summary.organizations[0];
    const blind = { ...org, signalCoverage: { ...org.signalCoverage, fresh: 0, stale: 3 } };
    expect(currentState({ ...summary, organizations: [blind] }, false).title).toBe("No current readings");
    expect(currentState({ ...summary, organizations: [org, blind] }, false).tone).toBe("warning");
    const problems = { ...org, openIssues: 2, monitorsDown: 1 };
    expect(currentState({ ...summary, organizations: [problems] }, false)).toMatchObject({
      tone: "urgent",
      signals: "1 monitor down · 2 open issues",
    });
  });
  test("preserves the view without passing arbitrary query values to the API", () => {
    expect(
      reviewQuery(reviewOptions(new URLSearchParams("period=99&incidentPage=-1&incidentFilter=unknown"))).size,
    ).toBe(0);
    const q = "period=7d&incidentFilter=resolved&incidentPage=2";
    expect(reviewQuery(reviewOptions(new URLSearchParams(q))).toString()).toBe(q);
  });
  test("distinguishes subsecond, short and long incidents", () => {
    expect([45, 16336, 61000, 3600000, 90360000].map(duration)).toEqual([
      "Less than 1 s",
      "16 s",
      "1 min 1 s",
      "1 h",
      "1 d 1 h",
    ]);
  });
  test("investigation opens the chosen source and instant, even for a recovery", () => {
    const item = {
      id: "incident",
      title: "Monitor",
      status: "RESOLVED" as const,
      startedAt: summary.review!.from,
      resolvedAt: summary.review!.to,
    };
    const problem: Problem = {
      organizationId: "org",
      systemId: "sys",
      severity: "CRITICAL",
      sourceId: "probe",
      sourceType: "HEARTBEAT",
      latest: item,
      occurrences: 3,
      longestMs: 30000,
    };
    const links = incidentLinks("one", problem, item, Date.parse(summary.generatedAt));
    expect(links.detail).toBe("/org/one/operations?tab=incidents&incident=incident");
    expect(links.map).toContain("focus=probe");
    const security = incidentLinks("one", { ...problem, sourceType: "CVENGINE" }, item);
    expect(security.map).not.toContain("focus=");
    expect(security.duty).not.toContain("focus=");
    expect(links.map).toContain("slot=7");
    expect(links.duty).toContain("mode=duty");
    expect(incidentLinks("one", problem, item, Date.parse("2028-01-01")).historical).toBe(false);
  });
});
