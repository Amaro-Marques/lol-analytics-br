import { describe, expect, it } from "vitest";
import { searchFailure } from "./search";

describe("searchFailure", () => {
  it("pede o Riot ID quando a página abre sem busca", () => {
    expect(searchFailure({ regionValid: true, riotIdValid: false, riotIdEmpty: true })).toEqual({
      title: "Buscar invocador",
      detail: expect.stringContaining("Nome#TAG"),
      alert: false,
    });
  });

  it("aponta o formato quando o Riot ID foi digitado errado", () => {
    const failure = searchFailure({ regionValid: true, riotIdValid: false, riotIdEmpty: false });
    expect(failure.title).toBe("Riot ID inválido");
    expect(failure.alert).toBe(true);
  });

  it("aponta a região quando só ela está fora da lista", () => {
    const failure = searchFailure({ regionValid: false, riotIdValid: true, riotIdEmpty: false });
    expect(failure.title).toBe("Região indisponível");
    expect(failure.detail).toContain("seletor");
  });

  it("junta os dois problemas quando região e Riot ID falham", () => {
    const failure = searchFailure({ regionValid: false, riotIdValid: false, riotIdEmpty: false });
    expect(failure.title).toBe("Busca inválida");
    expect(failure.detail).toContain("região");
    expect(failure.detail).toContain("Nome#TAG");
  });
});
