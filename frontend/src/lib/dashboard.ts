import type { DashboardSummary, SignalCoverageState } from "@/lib/monitoring";

export type AggregateCoverage = DashboardSummary["organizations"][number]["signalCoverage"];

export function aggregateCoverage(summary: DashboardSummary): AggregateCoverage {
  const values = summary.organizations.map(item => item.signalCoverage);
  const total = values.reduce((sum, item) => sum + item.total, 0);
  const fresh = values.reduce((sum, item) => sum + item.fresh, 0);
  const stale = values.reduce((sum, item) => sum + item.stale, 0);
  const missing = values.reduce((sum, item) => sum + item.missing, 0);
  const latestSignalAt = values.map(item => item.latestSignalAt)
    .filter((value): value is string => Boolean(value))
    .sort((left, right) => Date.parse(right) - Date.parse(left))[0];
  const state: SignalCoverageState = total === 0 ? "NO_DATA"
    : fresh === total ? "CURRENT"
      : fresh > 0 ? "PARTIAL"
        : stale > 0 ? "STALE" : "NO_DATA";
  return { total, fresh, stale, missing, latestSignalAt, state };
}
