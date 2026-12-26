import { describe, expect, it } from "vitest";
import { refuseWorkerE2e } from "./refuse-e2e";

describe("refuseWorkerE2e", () => {
  it("recusa E2E=1 e cita só o nome da variável", () => {
    expect(() => refuseWorkerE2e({ E2E: "1" })).toThrow(/E2E/);
    expect(() => refuseWorkerE2e({ E2E: "1" })).not.toThrow(/VERCEL|postgres|redis/i);
  });

  it("recusa E2E=1 mesmo com espaço ou quebra de linha", () => {
    for (const e2e of ["1 ", " 1", "1\n"]) {
      expect(() => refuseWorkerE2e({ E2E: e2e }), e2e).toThrow(/E2E/);
    }
  });

  it("deixa o worker seguir sem E2E", () => {
    expect(() => refuseWorkerE2e({})).not.toThrow();
  });
});
