import { afterEach, describe, expect, it, vi } from "vitest";
import { logFailure } from "./log-failure";
import { VisitorLimitError } from "./visitor-cap";

describe("registro de falhas", () => {
  afterEach(() => vi.restoreAllMocks());

  it("trata a recusa do teto como aviso, sem pilha nem detalhe", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const refusal = new VisitorLimitError(1000);

    logFailure("Falha ao carregar o perfil", "br1", refusal, { error: refusal });

    expect(warn).toHaveBeenCalledExactlyOnceWith("Consulta recusada pelo teto por visitante", {
      region: "br1",
    });
    expect(error).not.toHaveBeenCalled();
  });

  it("mantém os outros erros em console.error", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = new Error("banco fora");

    logFailure("Falha ao carregar o perfil", "br1", failure, { status: null, error: failure });

    expect(error).toHaveBeenCalledExactlyOnceWith("Falha ao carregar o perfil", {
      region: "br1",
      status: null,
      error: failure,
    });
    expect(warn).not.toHaveBeenCalled();
  });
});
