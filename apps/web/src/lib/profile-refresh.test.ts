import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RiotApiError, RiotBusyError, RiotResponseError } from "@lol/riot/errors";

const { store, redisState, riot } = vi.hoisted(() => ({
  store: new Map<string, { value: string; expiresAtMs: number }>(),
  redisState: { status: "ready" },
  riot: {
    getAccountByRiotId: vi.fn(),
    getSummonerByPuuid: vi.fn(),
    getLeagueEntriesByPuuid: vi.fn(),
    getMatchIds: vi.fn(),
    getMatch: vi.fn(),
  },
}));

// Redis em memória com o que a atualização usa: GET, SET com EX e NX, e PTTL.
vi.mock("ioredis", () => ({
  Redis: class {
    get status() {
      return redisState.status;
    }
    once() {}
    on() {}
    off() {}
    async get(key: string) {
      return live(key)?.value ?? null;
    }
    async set(key: string, value: string, _ex: "EX", seconds: number, nx?: "NX") {
      if (nx === "NX" && live(key) !== undefined) return null;
      store.set(key, { value, expiresAtMs: Date.now() + seconds * 1000 });
      return "OK";
    }
    async pttl(key: string) {
      const entry = live(key);
      return entry === undefined ? -2 : entry.expiresAtMs - Date.now();
    }
  },
}));

function live(key: string) {
  const entry = store.get(key);
  return entry !== undefined && entry.expiresAtMs > Date.now() ? entry : undefined;
}

vi.mock("./riot", () => {
  const forbidden = () => {
    throw new Error("a atualização usa o cliente próprio");
  };
  return {
    getVisitRiotClient: forbidden,
    getRefreshRiotClient: () => riot,
  };
});
vi.mock("next/cache", () => ({
  unstable_cache: <T>(fn: T) => fn,
  refresh: vi.fn(),
}));

import { refresh } from "next/cache";
import { refreshProfileAction } from "@/app/invocador/actions";
import { refreshProfile, refreshState } from "./profile-refresh";
import { CacheUnavailableError } from "./redis";
import type { Profile } from "./profile";

const KEY = "profile:v4:br1:fulano#br1";
const LOCK = "profile-refresh:v1:br1:fulano#br1";
const START = new Date("2026-12-22T15:00:30Z").getTime();

function match(matchId: string) {
  return {
    metadata: { matchId },
    info: {
      gameCreation: Number(matchId.slice(4)),
      gameDuration: 1800,
      gameVersion: "16.23.1",
      participants: [{ puuid: "me", championId: 103, win: true, teamPosition: "MIDDLE" }],
    },
  };
}

function stored(): Profile {
  return JSON.parse(store.get(KEY)?.value ?? "null") as Profile;
}

function riotCalls(): number {
  return Object.values(riot).reduce((total, fn) => total + fn.mock.calls.length, 0);
}

/** Primeira atualização com duas partidas, e o relógio já depois do intervalo. */
async function seed() {
  await refreshProfile("br1", "Fulano", "BR1");
  vi.advanceTimersByTime(121_000);
  for (const fn of Object.values(riot)) fn.mockClear();
}

describe("atualização do perfil", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(START);
    vi.stubEnv("RIOT_API_KEY", "RGAPI-test-key");
    vi.stubEnv("DATABASE_URL", "postgres://lol:lol@localhost:5432/lol_analytics");
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");
    vi.stubEnv("INGEST_REGIONS", "br1");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    store.clear();
    redisState.status = "ready";
    vi.mocked(refresh).mockClear();
    for (const fn of Object.values(riot)) fn.mockReset();
    riot.getAccountByRiotId.mockResolvedValue({ puuid: "me", gameName: "Fulano", tagLine: "BR1" });
    riot.getSummonerByPuuid.mockResolvedValue({ summonerLevel: 100, profileIconId: 1 });
    riot.getLeagueEntriesByPuuid.mockResolvedValue([]);
    riot.getMatchIds.mockResolvedValue(["BR1_2", "BR1_1"]);
    riot.getMatch.mockImplementation(async ({ matchId }: { matchId: string }) => match(matchId));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("no sucesso grava os dados novos por cima dos antigos, com prioridade user", async () => {
    await seed();
    riot.getSummonerByPuuid.mockResolvedValue({ summonerLevel: 101, profileIconId: 1 });

    const outcome = await refreshProfile("br1", "Fulano", "BR1");

    expect(outcome).toEqual({ status: "updated", nextAtMs: Date.now() + 120_000 });
    expect(stored()).toMatchObject({ level: 101, fetchedAtMs: Date.now() });
    expect(riot.getAccountByRiotId).toHaveBeenCalledWith(
      expect.objectContaining({ priority: "user" }),
    );
  });

  it("reaproveita as partidas em cache e só busca as novas", async () => {
    await seed();
    riot.getMatchIds.mockResolvedValue(["BR1_3", "BR1_2", "BR1_1"]);

    await refreshProfile("br1", "Fulano", "BR1");

    expect(riot.getMatch).toHaveBeenCalledOnce();
    expect(riot.getMatch).toHaveBeenCalledWith(expect.objectContaining({ matchId: "BR1_3" }));
    expect(riotCalls()).toBe(5);
    expect(stored().recent.map((item) => item.matchId)).toEqual(["BR1_3", "BR1_2", "BR1_1"]);
  });

  it("dentro de dois minutos dos dados em cache não chama a Riot", async () => {
    await refreshProfile("br1", "Fulano", "BR1");
    store.delete(LOCK);
    for (const fn of Object.values(riot)) fn.mockClear();
    vi.advanceTimersByTime(119_000);

    await expect(refreshProfile("br1", "FULANO", "br1")).resolves.toEqual({
      status: "wait",
      newer: true,
      nextAtMs: START + 120_000,
    });
    expect(riotCalls()).toBe(0);
  });

  it("com a reserva ocupada espera, sem chamar a Riot e sem dizer que há dado novo", async () => {
    store.set(LOCK, { value: "1", expiresAtMs: Date.now() + 50_000 });

    await expect(refreshProfile("br1", "Fulano", "BR1")).resolves.toEqual({
      status: "wait",
      newer: false,
      nextAtMs: Date.now() + 50_000,
    });
    expect(riotCalls()).toBe(0);
  });

  it("dois cliques ao mesmo tempo fazem uma busca só", async () => {
    const outcomes = await Promise.all([
      refreshProfile("br1", "Fulano", "BR1"),
      refreshProfile("br1", "Fulano", "BR1"),
    ]);

    expect(outcomes.map((outcome) => outcome.status).sort()).toEqual(["updated", "wait"]);
    expect(riot.getAccountByRiotId).toHaveBeenCalledOnce();
  });

  it.each([
    ["429 na conta", () => riot.getAccountByRiotId.mockRejectedValue(new RiotApiError(429, "/a"))],
    ["429 numa partida", () => riot.getMatch.mockRejectedValue(new RiotApiError(429, "/m"))],
    ["limiter cheio", () => riot.getMatch.mockRejectedValue(new RiotBusyError("/m"))],
    ["5xx numa partida", () => riot.getMatch.mockRejectedValue(new RiotApiError(503, "/m"))],
    ["chave recusada", () => riot.getMatch.mockRejectedValue(new RiotApiError(403, "/m"))],
  ])("com %s não grava e mantém a reserva", async (_name, fail) => {
    await seed();
    const before = store.get(KEY)?.value;
    riot.getMatchIds.mockResolvedValue(["BR1_3", "BR1_2", "BR1_1"]);
    fail();

    const outcome = await refreshProfile("br1", "Fulano", "BR1");

    expect(outcome).toMatchObject({ status: "failed", nextAtMs: Date.now() + 120_000 });
    expect(store.get(KEY)?.value).toBe(before);
    await expect(refreshProfile("br1", "Fulano", "BR1")).resolves.toMatchObject({
      status: "wait",
      newer: false,
    });
  });

  it.each([
    ["404", new RiotApiError(404, "/m")],
    ["resposta fora do formato", new RiotResponseError("/m", "campo ausente")],
  ])("partida com %s é contada como indisponível", async (_name, error) => {
    riot.getMatch.mockRejectedValueOnce(error);

    await expect(refreshProfile("br1", "Fulano", "BR1")).resolves.toMatchObject({
      status: "updated",
    });
    expect(stored()).toMatchObject({ unavailableMatches: 1 });
    expect(stored().recent).toHaveLength(1);
  });

  it("com o Redis fora não chama a Riot", async () => {
    redisState.status = "reconnecting";

    await expect(refreshProfile("br1", "Fulano", "BR1")).rejects.toBeInstanceOf(
      CacheUnavailableError,
    );
    await expect(refreshProfileAction("br1", "Fulano", "BR1")).resolves.toEqual({
      status: "failed",
      message: "Atualização indisponível agora.",
    });
    expect(riotCalls()).toBe(0);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("o texto de espera mostra o horário de São Paulo, no minuto de cima", () => {
    // 15:02:30 UTC é 12:02:30 em São Paulo.
    const nextAtMs = START + 120_000;
    expect(refreshState({ status: "wait", newer: true, nextAtMs }).message).toBe(
      "Este perfil foi atualizado há pouco. Você poderá atualizar de novo às 12:03.",
    );
    expect(refreshState({ status: "wait", newer: false, nextAtMs }).message).toBe(
      "Você poderá atualizar de novo às 12:03.",
    );
    expect(
      refreshState({ status: "failed", error: new RiotApiError(429, "/a"), nextAtMs }).message,
    ).toBe(
      "Muitas consultas agora. Os dados na tela continuam os de antes. Você poderá atualizar de novo às 12:03.",
    );
  });

  describe("action", () => {
    it.each([
      ["região não servida", ["kr", "Fulano", "BR1"]],
      ["região desconhecida", ["xx", "Fulano", "BR1"]],
      ["Riot ID inválido", ["br1", "ab", "BR1"]],
      ["tipo errado", ["br1", ["Fulano"], "BR1"]],
      ["valor ausente", ["br1", "Fulano", undefined]],
    ])("recusa %s sem chamar a Riot", async (_name, [region, gameName, tagLine]) => {
      await expect(refreshProfileAction(region, gameName, tagLine)).resolves.toEqual({
        status: "failed",
        message: "Não foi possível atualizar este perfil.",
      });
      expect(riotCalls()).toBe(0);
      expect(store.size).toBe(0);
      expect(refresh).not.toHaveBeenCalled();
    });

    it("no sucesso grava o perfil e devolve o texto pronto", async () => {
      await expect(refreshProfileAction("BR1", "Fulano", "BR1")).resolves.toEqual({
        status: "updated",
        message: "Dados atualizados.",
        nextAtMs: Date.now() + 120_000,
      });
      expect(stored()).toMatchObject({ level: 100 });
    });

    it("com um erro inesperado não lança: avisa e registra sem o nome do jogador", async () => {
      // Uma falha fora da busca na Riot, que já tem tratamento próprio.
      vi.mocked(refresh).mockImplementationOnce(() => {
        throw new TypeError("Fulano#BR1");
      });

      await expect(refreshProfileAction("br1", "Fulano", "BR1")).resolves.toEqual({
        status: "failed",
        message: "Atualização indisponível agora.",
      });
      expect(console.error).toHaveBeenCalledWith("Falha ao atualizar o perfil", {
        region: "br1",
        status: null,
        error: "TypeError",
      });
    });

    it("renderiza de novo só quando há dado novo no cache", async () => {
      await expect(refreshProfileAction("br1", "Fulano", "BR1")).resolves.toMatchObject({
        status: "updated",
      });
      expect(refresh).toHaveBeenCalledTimes(1);

      // Outro visitante, dentro do intervalo: a tela dele ainda pode estar velha.
      await expect(refreshProfileAction("br1", "Fulano", "BR1")).resolves.toMatchObject({
        status: "wait",
      });
      expect(refresh).toHaveBeenCalledTimes(2);

      // Cache vencido com a reserva ocupada: renderizar de novo arriscaria perder a tela.
      store.delete(KEY);
      await expect(refreshProfileAction("br1", "Fulano", "BR1")).resolves.toMatchObject({
        status: "wait",
      });
      expect(refresh).toHaveBeenCalledTimes(2);
    });

    it("na falha da Riot devolve o aviso, sem renderizar de novo e sem o nome no log", async () => {
      riot.getAccountByRiotId.mockRejectedValue(new RiotApiError(429, "/por-riot-id/Fulano"));

      await expect(refreshProfileAction("br1", "Fulano", "BR1")).resolves.toMatchObject({
        status: "failed",
        nextAtMs: Date.now() + 120_000,
      });
      expect(refresh).not.toHaveBeenCalled();
      expect(console.error).toHaveBeenCalledWith("Falha ao atualizar o perfil", {
        region: "br1",
        status: 429,
        error: "RiotApiError",
      });
    });
  });
});
