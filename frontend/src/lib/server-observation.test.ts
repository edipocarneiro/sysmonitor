import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServerItem } from "./inventory";
import { serverObservation } from "./server-observation";

const sample = { status:"ACTIVE", monitoringMethod:"AGENT", telemetryCollectedAt:"2026-12-11T00:00:00Z" } as ServerItem;
describe("serverObservation",()=>{
  afterEach(()=>vi.useRealTimers());
  it("uses the same inclusive twelve-hour window as the dashboard",()=>{
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-11T12:00:00Z"));
    expect(serverObservation(sample).tone).toBe("active");
    vi.advanceTimersByTime(1);
    expect(serverObservation(sample).tone).toBe("warning");
  });
  it("preserves evidence after switching collection off",()=>{
    expect(serverObservation({...sample,monitoringMethod:"MANUAL"}).detail).toContain("Última amostra");
    expect(serverObservation({...sample,status:"DISABLED"}).tone).toBe("suspended");
    expect(serverObservation({...sample,telemetryCollectedAt:undefined}).tone).toBe("offline");
  });
});
