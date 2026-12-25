import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RequestScheduler } from "./scheduler";

describe("RequestScheduler", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("com fator 0,3 usa 6 por segundo e 30 por 2 min", async () => {
    const scheduler = new RequestScheduler(Date.now, 0.3);
    const granted: number[] = [];
    const pending = Array.from({ length: 8 }, (_, index) =>
      scheduler
        .acquire({ region: "br1", method: "summoner-v4/by-puuid", priority: "user" })
        .then(() => granted.push(index)),
    );

    await vi.advanceTimersByTimeAsync(0);
    expect(granted).toHaveLength(6);

    await vi.advanceTimersByTimeAsync(1_000);
    await Promise.all(pending);
    expect(granted).toHaveLength(8);
  });

  it("concede chamadas de usuário antes de ingestão que chegou antes", async () => {
    const scheduler = new RequestScheduler();
    // match-v5/ids usa o host regional: o bucket de app é o cluster, não a plataforma.
    scheduler.observeAppLimit("r:americas", [{ limit: 1, seconds: 1 }]);
    const granted: string[] = [];
    const track = (label: string, priority: "user" | "ingest") =>
      void scheduler
        .acquire({ region: "br1", method: "match-v5/ids", priority })
        .then(() => granted.push(label));

    track("ingest-1", "ingest");
    track("ingest-2", "ingest");
    track("user", "user");

    await vi.advanceTimersByTimeAsync(0);
    expect(granted).toEqual(["ingest-1"]);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(granted).toEqual(["ingest-1", "user"]);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(granted).toEqual(["ingest-1", "user", "ingest-2"]);
  });

  it("um método bloqueado não segura chamadas de outro método", async () => {
    const scheduler = new RequestScheduler();
    // match-v5/match é regional; summoner-v4 fica em p:br1 e não espera este bloqueio.
    scheduler.blockMethod("r:americas", "match-v5/match", Date.now() + 60_000);
    const granted: string[] = [];

    void scheduler
      .acquire({ region: "br1", method: "match-v5/match", priority: "user" })
      .then(() => granted.push("bloqueado"));
    void scheduler
      .acquire({ region: "br1", method: "summoner-v4/by-puuid", priority: "ingest" })
      .then(() => granted.push("livre"));

    await vi.advanceTimersByTimeAsync(0);
    expect(granted).toEqual(["livre"]);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(granted).toEqual(["livre", "bloqueado"]);
  });

  it("limita cada região separadamente", async () => {
    const scheduler = new RequestScheduler();
    scheduler.observeAppLimit("br1", [{ limit: 1, seconds: 1 }]);
    const granted: string[] = [];

    void scheduler
      .acquire({ region: "br1", method: "m", priority: "ingest" })
      .then(() => granted.push("br1-1"));
    void scheduler
      .acquire({ region: "br1", method: "m", priority: "ingest" })
      .then(() => granted.push("br1-2"));
    void scheduler
      .acquire({ region: "kr", method: "m", priority: "ingest" })
      .then(() => granted.push("kr-1"));

    await vi.advanceTimersByTimeAsync(0);
    expect(granted).toEqual(["br1-1", "kr-1"]);
  });
});
