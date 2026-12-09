import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRiotClient, type FetchLike } from "./client";
import { RiotApiError, RiotNetworkError, RiotResponseError } from "./errors";

const SUMMONER = {
  puuid: "puuid-1",
  profileIconId: 4,
  revisionDate: 1_700_000_000_000,
  summonerLevel: 300,
};

const SUMMONER_ARGS = { region: "br1", puuid: "puuid-1", priority: "user" } as const;

function json(body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function status(code: number, headers: Record<string, string> = {}): Response {
  return new Response(null, { status: code, headers });
}

/** Responde, na ordem, com cada item: um Response, ou um Error que vira falha de rede. */
function scriptedFetch(...steps: (Response | Error)[]) {
  const queue = [...steps];
  return vi.fn<FetchLike>(async () => {
    const next = queue.shift();
    if (next === undefined) throw new Error("fetch chamado mais vezes que o esperado");
    if (next instanceof Error) throw next;
    return next;
  });
}

describe("createRiotClient", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("envia a chave no header e usa o host da plataforma no SUMMONER-V4", async () => {
    const fetchMock = scriptedFetch(json(SUMMONER));
    const client = createRiotClient({ apiKey: "RGAPI-teste", fetch: fetchMock });

    const summoner = await client.getSummonerByPuuid(SUMMONER_ARGS);

    expect(summoner.summonerLevel).toBe(300);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://br1.api.riotgames.com/lol/summoner/v4/summoners/by-puuid/puuid-1",
      expect.objectContaining({
        headers: expect.objectContaining({ "X-Riot-Token": "RGAPI-teste" }),
      }),
    );
  });

  it("com baseUrl, chama o host informado em vez da API real", async () => {
    const fetchMock = scriptedFetch(json(SUMMONER));
    const client = createRiotClient({
      apiKey: "RGAPI-teste",
      fetch: fetchMock,
      baseUrl: "http://127.0.0.1:4010/",
    });

    await client.getSummonerByPuuid(SUMMONER_ARGS);

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:4010/lol/summoner/v4/summoners/by-puuid/puuid-1",
      expect.anything(),
    );
  });

  it("usa o cluster regional da região no ACCOUNT-V1 e codifica o Riot ID", async () => {
    const fetchMock = scriptedFetch(json({ puuid: "p", gameName: "Foo Bar", tagLine: "BR1" }));
    const client = createRiotClient({ apiKey: "k", fetch: fetchMock });

    await client.getAccountByRiotId({
      region: "kr",
      gameName: "Foo Bar",
      tagLine: "BR1",
      priority: "user",
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://asia.api.riotgames.com/riot/account/v1/accounts/by-riot-id/Foo%20Bar/BR1",
      expect.anything(),
    );
  });

  it("ACCOUNT-V1 por PUUID usa o cluster regional", async () => {
    const fetchMock = scriptedFetch(json({ puuid: "p", gameName: "Foo", tagLine: "BR1" }));
    const client = createRiotClient({ apiKey: "k", fetch: fetchMock });

    const account = await client.getAccountByPuuid({ region: "br1", puuid: "p", priority: "user" });

    expect(account.gameName).toBe("Foo");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://americas.api.riotgames.com/riot/account/v1/accounts/by-puuid/p",
      expect.anything(),
    );
  });

  it("SPECTATOR-V5 usa o host da plataforma e o 404 (fora de partida) não é repetido", async () => {
    const fetchMock = scriptedFetch(status(404));
    const client = createRiotClient({ apiKey: "k", fetch: fetchMock });

    await expect(
      client.getActiveGameByPuuid({ region: "br1", puuid: "puuid-1", priority: "user" }),
    ).rejects.toMatchObject({ status: 404 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://br1.api.riotgames.com/lol/spectator/v5/active-games/by-summoner/puuid-1",
      expect.anything(),
    );
  });

  it("SPECTATOR-V5 lê a partida e não expõe a chave de observador", async () => {
    const fetchMock = scriptedFetch(
      json({
        gameId: 1,
        gameMode: "CLASSIC",
        gameType: "MATCHED_GAME",
        gameStartTime: 1_000,
        observers: { encryptionKey: "segredo-do-observador" },
        participants: [
          {
            puuid: "p1",
            teamId: 100,
            championId: 266,
            bot: false,
            riotId: "Foo#BR1",
            spell1Id: 4,
            spell2Id: 12,
            perks: { perkIds: [8010, 9111], perkStyle: 8000, perkSubStyle: 8400 },
          },
        ],
        bannedChampions: [{ championId: 157, teamId: 100, pickTurn: 1 }],
      }),
    );
    const client = createRiotClient({ apiKey: "k", fetch: fetchMock });

    const game = await client.getActiveGameByPuuid({
      region: "br1",
      puuid: "puuid-1",
      priority: "user",
    });

    expect(game.participants).toEqual([
      {
        puuid: "p1",
        teamId: 100,
        championId: 266,
        bot: false,
        riotId: "Foo#BR1",
        spell1Id: 4,
        spell2Id: 12,
        perks: { perkIds: [8010, 9111], perkStyle: 8000, perkSubStyle: 8400 },
      },
    ]);
    expect(game.bannedChampions).toEqual([{ championId: 157, teamId: 100, pickTurn: 1 }]);
    expect(JSON.stringify(game)).not.toContain("segredo-do-observador");
  });

  it("SPECTATOR-V5 aceita runas fora do formato e segue sem elas", async () => {
    const fetchMock = scriptedFetch(
      json({
        gameId: 1,
        gameMode: "CLASSIC",
        gameType: "MATCHED_GAME",
        gameStartTime: 1_000,
        participants: [
          { puuid: "p1", teamId: 100, championId: 266, bot: false, perks: { perkIds: "x" } },
        ],
      }),
    );
    const client = createRiotClient({ apiKey: "k", fetch: fetchMock });

    const game = await client.getActiveGameByPuuid({
      region: "br1",
      puuid: "puuid-1",
      priority: "user",
    });

    expect(game.participants[0]?.perks).toBeUndefined();
    expect(game.participants[0]?.championId).toBe(266);
  });

  it("CHAMPION-MASTERY-V4 usa o host da plataforma e descarta entrada fora do formato", async () => {
    const fetchMock = scriptedFetch(
      json([
        { championId: 103, championLevel: 12, championPoints: 150_000, lastPlayTime: 1 },
        { championId: "?", championLevel: 1, championPoints: 0 },
      ]),
    );
    const client = createRiotClient({ apiKey: "k", fetch: fetchMock });

    const masteries = await client.getChampionMasteries(SUMMONER_ARGS);

    expect(masteries).toEqual([
      { championId: 103, championLevel: 12, championPoints: 150_000, lastPlayTime: 1 },
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://br1.api.riotgames.com/lol/champion-mastery/v4/champion-masteries/by-puuid/puuid-1",
      expect.anything(),
    );
  });

  it("LEAGUE-V4 por PUUID descarta entrada com elo desconhecido e mantém a solo/duo", async () => {
    const fetchMock = scriptedFetch(
      json([
        {
          queueType: "RANKED_SOLO_5x5",
          tier: "PLATINUM",
          rank: "II",
          leaguePoints: 78,
          wins: 1,
          losses: 2,
        },
        { queueType: "RANKED_NOVA", tier: "NOVO_ELO", leaguePoints: 0, wins: 0, losses: 0 },
      ]),
    );
    const client = createRiotClient({ apiKey: "k", fetch: fetchMock });

    const entries = await client.getLeagueEntriesByPuuid(SUMMONER_ARGS);

    expect(entries).toHaveLength(1);
    expect(entries[0]?.queueType).toBe("RANKED_SOLO_5x5");
  });

  it("MATCH-V5 timeline usa o cluster regional e devolve os pontos de habilidade", async () => {
    const fetchMock = scriptedFetch(
      json({
        metadata: { matchId: "BR1_1", participants: ["puuid-1"] },
        info: {
          frames: [
            {
              events: [
                {
                  type: "SKILL_LEVEL_UP",
                  timestamp: 500,
                  participantId: 1,
                  skillSlot: 2,
                  levelUpType: "NORMAL",
                },
              ],
            },
          ],
        },
      }),
    );
    const client = createRiotClient({ apiKey: "RGAPI-teste", fetch: fetchMock });

    const timeline = await client.getMatchTimeline({
      region: "br1",
      matchId: "BR1_1",
      priority: "ingest",
    });

    expect(timeline.skillLevelUps).toEqual([
      {
        type: "SKILL_LEVEL_UP",
        timestamp: 500,
        participantId: 1,
        skillSlot: 2,
        levelUpType: "NORMAL",
      },
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://americas.api.riotgames.com/lol/match/v5/matches/BR1_1/timeline",
      expect.anything(),
    );
  });

  it("resposta fora do schema vira RiotResponseError e não é repetida", async () => {
    const fetchMock = scriptedFetch(json({ puuid: "" }));
    const client = createRiotClient({ apiKey: "k", fetch: fetchMock });

    await expect(client.getSummonerByPuuid(SUMMONER_ARGS)).rejects.toBeInstanceOf(
      RiotResponseError,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("descarta o corpo do erro para devolver a conexão", async () => {
    let cancelled = false;
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("nao encontrado"));
        controller.close();
      },
      cancel() {
        cancelled = true;
      },
    });
    const fetchMock = scriptedFetch(new Response(body, { status: 404 }));
    const client = createRiotClient({ apiKey: "k", fetch: fetchMock });

    await expect(client.getSummonerByPuuid(SUMMONER_ARGS)).rejects.toMatchObject({ status: 404 });
    expect(cancelled).toBe(true);
  });

  it("erro 4xx não é repetido", async () => {
    const fetchMock = scriptedFetch(status(404));
    const client = createRiotClient({ apiKey: "k", fetch: fetchMock });

    await expect(client.getSummonerByPuuid(SUMMONER_ARGS)).rejects.toMatchObject({ status: 404 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("429 espera o Retry-After informado e tenta de novo", async () => {
    const fetchMock = scriptedFetch(
      status(429, { "Retry-After": "2", "X-Rate-Limit-Type": "application" }),
      json(SUMMONER),
    );
    const client = createRiotClient({ apiKey: "k", fetch: fetchMock });

    const promise = client.getSummonerByPuuid(SUMMONER_ARGS);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toMatchObject({ summonerLevel: 300 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("5xx é repetido com backoff e falha ao esgotar as tentativas", async () => {
    const fetchMock = scriptedFetch(status(503), status(503), status(503));
    const client = createRiotClient({
      apiKey: "k",
      fetch: fetchMock,
      maxRetries: 2,
      random: () => 0,
    });

    const failure = client.getSummonerByPuuid(SUMMONER_ARGS).catch((error: unknown) => error);
    await vi.runAllTimersAsync();

    const error = await failure;
    expect(error).toBeInstanceOf(RiotApiError);
    expect((error as RiotApiError).status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("falha de rede é repetida e a chamada seguinte funciona", async () => {
    const fetchMock = scriptedFetch(new TypeError("fetch failed"), json(SUMMONER));
    const client = createRiotClient({ apiKey: "k", fetch: fetchMock, random: () => 0 });

    const promise = client.getSummonerByPuuid(SUMMONER_ARGS);
    await vi.runAllTimersAsync();

    await expect(promise).resolves.toMatchObject({ summonerLevel: 300 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("falha de rede sem tentativas restantes vira RiotNetworkError", async () => {
    const fetchMock = scriptedFetch(new TypeError("fetch failed"));
    const client = createRiotClient({ apiKey: "k", fetch: fetchMock, maxRetries: 0 });

    await expect(client.getSummonerByPuuid(SUMMONER_ARGS)).rejects.toBeInstanceOf(RiotNetworkError);
  });

  it("lê X-App-Rate-Limit da resposta e espera a janela informada pela Riot", async () => {
    const fetchMock = scriptedFetch(json(SUMMONER, { "X-App-Rate-Limit": "1:1" }), json(SUMMONER));
    const client = createRiotClient({ apiKey: "k", fetch: fetchMock });

    await client.getSummonerByPuuid(SUMMONER_ARGS);
    const second = client.getSummonerByPuuid(SUMMONER_ARGS);

    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    await second;
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("sem resposta dentro do timeout, a chamada é cancelada e vira RiotNetworkError", async () => {
    vi.useRealTimers();
    // Um fetch que nunca responde e só rejeita quando o sinal é cancelado, como o real.
    const fetchMock = vi.fn<FetchLike>(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          signal?.addEventListener("abort", () => reject(signal.reason));
        }),
    );
    const client = createRiotClient({
      apiKey: "k",
      fetch: fetchMock,
      timeoutMs: 20,
      maxRetries: 0,
    });

    await expect(client.getSummonerByPuuid(SUMMONER_ARGS)).rejects.toBeInstanceOf(RiotNetworkError);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });
});
