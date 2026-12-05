import { describe, expect, it } from "vitest";
import { pickRate, toFourDecimals, wilsonLowerBound, winRate } from "./stats";

describe("wilsonLowerBound", () => {
  it("bate com o valor de referência para 50 vitórias em 100 jogos", () => {
    expect(wilsonLowerBound(50, 100)).toBeCloseTo(0.4038, 4);
  });

  it("bate com o valor de referência para 10 vitórias em 10 jogos", () => {
    expect(wilsonLowerBound(10, 10)).toBeCloseTo(0.7225, 4);
  });

  it("devolve 0 sem amostra e para zero vitórias", () => {
    expect(wilsonLowerBound(0, 0)).toBe(0);
    expect(wilsonLowerBound(0, 10)).toBeCloseTo(0, 10);
  });

  it("fica sempre abaixo da taxa bruta", () => {
    expect(wilsonLowerBound(60, 100)).toBeLessThan(0.6);
    expect(wilsonLowerBound(1, 2)).toBeLessThan(0.5);
  });

  it("sobe com o tamanho da amostra quando a taxa bruta é a mesma", () => {
    const small = wilsonLowerBound(6, 10);
    const medium = wilsonLowerBound(60, 100);
    const large = wilsonLowerBound(600, 1000);

    expect(small).toBeLessThan(medium);
    expect(medium).toBeLessThan(large);
  });

  it("recusa contagens impossíveis", () => {
    expect(() => wilsonLowerBound(11, 10)).toThrow(RangeError);
    expect(() => wilsonLowerBound(-1, 10)).toThrow(RangeError);
    expect(() => wilsonLowerBound(1.5, 10)).toThrow(RangeError);
  });
});

describe("winRate", () => {
  it("divide vitórias por jogos e devolve 0 sem jogos", () => {
    expect(winRate(3, 4)).toBe(0.75);
    expect(winRate(0, 0)).toBe(0);
  });
});

describe("pickRate", () => {
  it("é a fração dos jogos da posição", () => {
    expect(pickRate(5, 20)).toBe(0.25);
  });

  it("devolve 0 quando a posição não tem jogos", () => {
    expect(pickRate(0, 0)).toBe(0);
  });

  it("recusa mais jogos do que o total", () => {
    expect(() => pickRate(3, 2)).toThrow(RangeError);
  });
});

describe("toFourDecimals", () => {
  it("arredonda para 4 casas", () => {
    expect(toFourDecimals(0.403822)).toBe(0.4038);
    expect(toFourDecimals(0.12346)).toBe(0.1235);
  });
});
