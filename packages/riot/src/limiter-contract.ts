import { expect, it } from "vitest";
import { RiotBusyError } from "./errors";
import { RIOT_METHOD } from "./limit-scope";
import type { RateLimiter } from "./limiter";

export interface LimiterContract {
  create(): RateLimiter;
  advance(ms: number): Promise<void>;
}

const SUMMONER = RIOT_METHOD.summonerByPuuid;
const LEAGUE = RIOT_METHOD.leagueEntries;

/**
 * Suíte única do contrato. O PR B roda contra o RequestScheduler.
 * O RedisRateLimiter (PR C) reutiliza a mesma função; o caso de lote afirma o efeito
 * observável (5 pedidos e 3 vagas concedem 3), que no Lua é `granted`.
 */
export function runRateLimiterContract({ create, advance }: LimiterContract): void {
  it("atende user, depois user-bulk, depois ingest", async () => {
    const limiter = create();
    const until = Date.now() + 1_000;
    await limiter.blockApp("p:br1", until);
    await limiter.observeAppLimit("p:br1", [{ limit: 1, seconds: 1 }]);
    const granted: string[] = [];
    const track = (label: string, priority: "user" | "user-bulk" | "ingest") =>
      void limiter
        .acquire({ region: "br1", method: SUMMONER, priority })
        .then(() => granted.push(label));

    track("ingest", "ingest");
    track("bulk", "user-bulk");
    track("user", "user");

    await advance(0);
    expect(granted).toEqual([]);

    await advance(1_000);
    expect(granted).toEqual(["user"]);

    await advance(1_000);
    expect(granted).toEqual(["user", "bulk"]);

    await advance(1_000);
    expect(granted).toEqual(["user", "bulk", "ingest"]);
  });

  it("um método bloqueado não segura outro método do mesmo escopo", async () => {
    const limiter = create();
    await limiter.blockMethod("p:br1", SUMMONER, Date.now() + 60_000);
    const granted: string[] = [];

    void limiter
      .acquire({ region: "br1", method: SUMMONER, priority: "user" })
      .then(() => granted.push("bloqueado"));
    void limiter
      .acquire({ region: "br1", method: LEAGUE, priority: "ingest" })
      .then(() => granted.push("livre"));

    await advance(0);
    expect(granted).toEqual(["livre"]);

    await advance(60_000);
    expect(granted).toEqual(["livre", "bloqueado"]);
  });

  it("não deixa o bloqueio de p:br1 segurar la1", async () => {
    const limiter = create();
    await limiter.blockMethod("p:br1", SUMMONER, Date.now() + 60_000);
    const granted: string[] = [];

    void limiter
      .acquire({ region: "br1", method: SUMMONER, priority: "user" })
      .then(() => granted.push("br1"));
    void limiter
      .acquire({ region: "la1", method: SUMMONER, priority: "ingest" })
      .then(() => granted.push("la1"));

    await advance(0);
    expect(granted).toEqual(["la1"]);
  });

  it("faz br1, la1, la2 e na1 dividirem r:americas no MATCH-V5 e no ACCOUNT-V1", async () => {
    const limiter = create();
    await limiter.observeAppLimit("r:americas", [{ limit: 1, seconds: 1 }]);
    const granted: string[] = [];
    const track = (label: string, region: "br1" | "la1" | "la2" | "na1", method: string) =>
      void limiter.acquire({ region, method, priority: "ingest" }).then(() => granted.push(label));

    track("br-match", "br1", RIOT_METHOD.match);
    track("la-ids", "la1", RIOT_METHOD.matchIds);
    track("la2-account", "la2", RIOT_METHOD.accountByPuuid);
    track("na-riot-id", "na1", RIOT_METHOD.accountByRiotId);

    await advance(0);
    expect(granted).toEqual(["br-match"]);

    await advance(1_000);
    expect(granted).toEqual(["br-match", "la-ids"]);
  });

  it("separa p:br1 e p:la1 no SUMMONER-V4", async () => {
    const limiter = create();
    await limiter.observeAppLimit("p:br1", [{ limit: 1, seconds: 1 }]);
    await limiter.observeAppLimit("p:la1", [{ limit: 1, seconds: 1 }]);
    const granted: string[] = [];
    const track = (label: string, region: "br1" | "la1", method: string) =>
      void limiter.acquire({ region, method, priority: "user" }).then(() => granted.push(label));

    track("br-summoner", "br1", SUMMONER);
    track("la-summoner", "la1", SUMMONER);
    track("br-league", "br1", LEAGUE);

    await advance(0);
    expect(granted).toEqual(["br-summoner", "la-summoner"]);

    await advance(1_000);
    expect(granted).toEqual(["br-summoner", "la-summoner", "br-league"]);
  });

  it("concede 3 de 5 quando só há 3 vagas", async () => {
    const limiter = create();
    await limiter.observeAppLimit("p:br1", [{ limit: 3, seconds: 60 }]);
    const granted: number[] = [];
    const pending = Array.from({ length: 5 }, (_, index) =>
      limiter
        .acquire({ region: "br1", method: SUMMONER, priority: "user" })
        .then(() => granted.push(index)),
    );

    await advance(0);
    expect(granted).toEqual([0, 1, 2]);

    await advance(60_000);
    await Promise.all(pending);
    expect(granted).toEqual([0, 1, 2, 3, 4]);
  });

  it("rejeita com RiotBusyError quando o prazo vence e não consome a vaga", async () => {
    const limiter = create();
    await limiter.observeAppLimit("p:br1", [{ limit: 1, seconds: 10 }]);
    await limiter.acquire({ region: "br1", method: SUMMONER, priority: "user" });

    const rejected = limiter
      .acquire({ region: "br1", method: SUMMONER, priority: "user", maxWaitMs: 500 })
      .then(
        () => "concedida",
        (error: unknown) => error,
      );
    await advance(500);
    const error = await rejected;
    expect(error).toBeInstanceOf(RiotBusyError);
    expect(error).toMatchObject({ status: 429, local: true });
    expect((error as RiotBusyError).message).toBe(
      "Muitas consultas agora. Tente de novo em alguns segundos.",
    );

    let third = "esperando";
    const thirdGrant = limiter
      .acquire({ region: "br1", method: SUMMONER, priority: "user" })
      .then(() => {
        third = "concedida";
      });
    await advance(9_499);
    expect(third).toBe("esperando");
    await advance(1);
    await thirdGrant;
    expect(third).toBe("concedida");
  });

  it("concede na hora um pedido com maxWaitMs se a vaga já existe", async () => {
    const limiter = create();
    await limiter.acquire({
      region: "br1",
      method: SUMMONER,
      priority: "user",
      maxWaitMs: 0,
    });
  });

  it("rejeita na hora quando maxWaitMs é 0 e a vaga não existe", async () => {
    const limiter = create();
    await limiter.blockApp("p:br1", Date.now() + 10_000);
    const result = limiter
      .acquire({ region: "br1", method: SUMMONER, priority: "user", maxWaitMs: 0 })
      .then(
        () => "concedida",
        (error: unknown) => error,
      );

    await advance(0);
    expect(await result).toBeInstanceOf(RiotBusyError);
  });

  it("sem maxWaitMs espera a vaga além de um prazo curto", async () => {
    const limiter = create();
    await limiter.observeAppLimit("p:br1", [{ limit: 1, seconds: 5 }]);
    await limiter.acquire({ region: "br1", method: SUMMONER, priority: "ingest" });

    let state = "esperando";
    const pending = limiter
      .acquire({ region: "br1", method: SUMMONER, priority: "user" })
      .then(() => {
        state = "concedida";
      });

    await advance(4_000);
    expect(state).toBe("esperando");
    await advance(1_000);
    await pending;
    expect(state).toBe("concedida");
  });
}
