import { RiotApiError, RiotNetworkError, RiotResponseError } from "@lol/riot/errors";
import { describe, expect, it } from "vitest";
import { isPermanentError } from "./run";

describe("isPermanentError", () => {
  it.each([400, 401, 403, 404])("trata %i da Riot como erro definitivo", (status) => {
    expect(isPermanentError(new RiotApiError(status, "/lol/x"))).toBe(true);
  });

  it.each([429, 500, 503])("deixa %i para nova tentativa da fila", (status) => {
    expect(isPermanentError(new RiotApiError(status, "/lol/x"))).toBe(false);
  });

  it("trata resposta fora do schema como definitiva", () => {
    expect(isPermanentError(new RiotResponseError("/lol/x", "campo ausente"))).toBe(true);
  });

  it("deixa falha de rede e erros inesperados para nova tentativa", () => {
    expect(isPermanentError(new RiotNetworkError("/lol/x", new Error("ECONNRESET")))).toBe(false);
    expect(isPermanentError(new Error("bug"))).toBe(false);
  });
});
