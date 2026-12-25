import { describe, expect, it } from "vitest";
import { RiotApiError, RiotNetworkError } from "@lol/riot/errors";
import { riotFailure } from "./riot-failure";
import { VisitorLimitError } from "./visitor-cap";

describe("riotFailure", () => {
  it("pede para esperar quando a Riot limita as consultas", () => {
    expect(riotFailure(new RiotApiError(429, "/lol/summoner", 1_000)).title).toBe(
      "Muitas consultas agora",
    );
  });

  it("explica a chave recusada sem mostrar o código", () => {
    const failure = riotFailure(new RiotApiError(403, "/riot/account"));
    expect(failure.title).toBe("Consulta à Riot indisponível");
    expect(failure.detail).not.toContain("403");
  });

  it("separa falha de conexão de uma resposta de erro", () => {
    expect(riotFailure(new RiotNetworkError("/lol/summoner", new TypeError("fetch"))).title).toBe(
      "A Riot não respondeu",
    );
  });

  it("usa um aviso genérico para o resto", () => {
    expect(riotFailure(new Error("banco")).title).toBe("Busca indisponível");
  });

  it("explica o teto por visitante sem tela nova", () => {
    expect(riotFailure(new VisitorLimitError(90_000))).toEqual({
      title: "Muitas buscas em pouco tempo",
      detail: "Espere cerca de 2 min e tente de novo. Perfis vistos há pouco continuam abrindo.",
    });
  });
});
