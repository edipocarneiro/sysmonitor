import { describe, expect, it } from "vitest";
import { inferAgentPlatform } from "./agents";

describe("inferAgentPlatform", () => {
  it.each([
    ["Windows 11 Pro", "windows"],
    ["Microsoft Windows Server 2022", "windows"],
    ["Ubuntu Server", "linux"],
    ["Rocky Linux 9", "linux"],
    ["Other", null],
    [undefined, null],
  ])("maps %s to %s", (operatingSystem, expected) => {
    expect(inferAgentPlatform(operatingSystem)).toBe(expected);
  });
});
