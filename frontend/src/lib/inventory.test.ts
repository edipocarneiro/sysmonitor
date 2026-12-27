import { describe, expect, it } from "vitest";
import { formatServicePorts } from "./inventory";

describe("formatServicePorts", () => {
  it("normalizes, sorts and limits displayed ports", () => {
    expect(formatServicePorts([8484, 8383, 8484, 8483, 8384])).toBe("8383, 8384, 8483 +1");
  });

  it("ignores invalid ports and explains the lack of configuration", () => {
    expect(formatServicePorts([0, 65536, 80.5])).toBe("Not provided");
  });
});
