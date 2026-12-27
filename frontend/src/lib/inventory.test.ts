import { describe, expect, it } from "vitest";
import { formatServicePorts } from "./inventory";

describe("formatServicePorts", () => {
  it("normaliza, ordena e limita as portas exibidas", () => {
    expect(formatServicePorts([8484, 8383, 8484, 8483, 8384])).toBe("8383, 8384, 8483 +1");
  });

  it("ignora portas inválidas e explica a ausência de configuração", () => {
    expect(formatServicePorts([0, 65536, 80.5])).toBe("Não informada");
  });
});
