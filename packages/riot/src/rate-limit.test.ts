import { describe, expect, it } from "vitest";
import { RateBucket, parseRateLimitHeader } from "./rate-limit";

describe("parseRateLimitHeader", () => {
  it("lê os pares limite:segundos separados por vírgula", () => {
    expect(parseRateLimitHeader("20:1,100:120")).toEqual([
      { limit: 20, seconds: 1 },
      { limit: 100, seconds: 120 },
    ]);
  });

  it("retorna null quando o header está ausente ou malformado", () => {
    expect(parseRateLimitHeader(null)).toBeNull();
    expect(parseRateLimitHeader("")).toBeNull();
    expect(parseRateLimitHeader("abc")).toBeNull();
    expect(parseRateLimitHeader("0:1")).toBeNull();
    expect(parseRateLimitHeader("20:0")).toBeNull();
    expect(parseRateLimitHeader("20:1:3")).toBeNull();
  });
});

describe("RateBucket", () => {
  it("libera até o limite e depois espera a chamada mais antiga sair da janela", () => {
    const bucket = new RateBucket([{ limit: 2, seconds: 1 }]);
    bucket.record(1000);
    bucket.record(1200);

    expect(bucket.nextAvailableAt(1300)).toBe(2000);
    expect(bucket.nextAvailableAt(2100)).toBe(2100);
  });

  it("exige espaço em todas as janelas ao mesmo tempo", () => {
    const bucket = new RateBucket([
      { limit: 5, seconds: 1 },
      { limit: 2, seconds: 10 },
    ]);
    bucket.record(0);
    bucket.record(100);

    // A janela de 1s tem espaço, mas a de 10s está cheia até a chamada de 0ms sair.
    expect(bucket.nextAvailableAt(200)).toBe(10_000);
  });

  it("respeita o bloqueio informado pelo 429", () => {
    const bucket = new RateBucket([{ limit: 100, seconds: 1 }]);
    bucket.block(5000);

    expect(bucket.nextAvailableAt(1000)).toBe(5000);
  });
});
