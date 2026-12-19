import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRiotClient, type FetchLike } from "./client";
import { RiotBusyError } from "./errors";
import { RIOT_METHOD } from "./limit-scope";
import type { RateLimiter, SlotRequest } from "./limiter";

const SUMMONER = {
  puuid: "puuid-1",
  profileIconId: 4,
  revisionDate: 1,
  summonerLevel: 30,
};

const ACCOUNT = { puuid: "p", gameName: "Foo", tagLine: "BR1" };

function json(body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function status(code: number, headers: Record<string, string> = {}): Response {
  return new Response(null, { status: code, headers });
}

function scriptedFetch(...steps: (Response | Error)[]) {
  const queue = [...steps];
  return vi.fn<FetchLike>(async () => {
    const next = queue.shift();
    if (next === undefined) throw new Error("fetch chamado mais vezes que o esperado");
    if (next instanceof Error) throw next;
    return next;
  });
}

function recordingLimiter(fail?: "observe" | "block" | "acquire") {
  const acquires: SlotRequest[] = [];
  const observed: string[] = [];
  const blocked: string[] = [];
  const limiter: RateLimiter = {
    async acquire(request) {
      acquires.push(request);
      if (fail === "acquire") throw new Error("redis fora");
    },
    async observeAppLimit(scope) {
      observed.push(`app:${scope}`);
      if (fail === "observe") throw new Error("redis fora");
    },
    async observeMethodLimit(scope, method) {
      observed.push(`method:${scope}:${method}`);
      if (fail === "observe") throw new Error("redis fora");
    },
    async blockApp(scope) {
      blocked.push(`app:${scope}`);
      if (fail === "block") throw new Error("redis fora");
    },
    async blockMethod(scope, method) {
      blocked.push(`method:${scope}:${method}`);
      if (fail === "block") throw new Error("redis fora");
    },
  };
  return { limiter, acquires, observed, blocked };
}

const LIMIT_HEADERS = { "X-App-Rate-Limit": "100:120", "X-Method-Rate-Limit": "1000:60" };

describe("limiter injetado no cliente", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("observa o host da chamada e repassa prioridade e maxLimiterWaitMs", async () => {
    const recorded = recordingLimiter();
    const fetchMock = scriptedFetch(
      json(["BR1_1"], LIMIT_HEADERS),
      json(["LA1_1"], LIMIT_HEADERS),
      json(ACCOUNT, LIMIT_HEADERS),
      json(SUMMONER, LIMIT_HEADERS),
      json(SUMMONER, LIMIT_HEADERS),
      json(ACCOUNT, LIMIT_HEADERS),
    );
    const client = createRiotClient({
      apiKey: "k",
      fetch: fetchMock,
      limiter: recorded.limiter,
      maxLimiterWaitMs: 4_000,
    });

    await client.getMatchIds({ region: "br1", puuid: "p", priority: "user" });
    await client.getMatchIds({ region: "la1", puuid: "p", priority: "ingest" });
    await client.getAccountByPuuid({ region: "br1", puuid: "p", priority: "user-bulk" });
    await client.getSummonerByPuuid({ region: "br1", puuid: "p", priority: "user" });
    await client.getSummonerByPuuid({ region: "la1", puuid: "p", priority: "user" });
    await client.getAccountByRiotId({
      region: "kr",
      gameName: "Foo",
      tagLine: "KR1",
      priority: "user",
    });

    expect(recorded.observed).toEqual([
      "app:r:americas",
      `method:r:americas:${RIOT_METHOD.matchIds}`,
      "app:r:americas",
      `method:r:americas:${RIOT_METHOD.matchIds}`,
      "app:r:americas",
      `method:r:americas:${RIOT_METHOD.accountByPuuid}`,
      "app:p:br1",
      `method:p:br1:${RIOT_METHOD.summonerByPuuid}`,
      "app:p:la1",
      `method:p:la1:${RIOT_METHOD.summonerByPuuid}`,
      "app:r:asia",
      `method:r:asia:${RIOT_METHOD.accountByRiotId}`,
    ]);
    expect(recorded.acquires.map((call) => call.region)).toEqual([
      "br1",
      "la1",
      "br1",
      "br1",
      "la1",
      "kr",
    ]);
    expect(recorded.acquires.map((call) => call.priority)).toEqual([
      "user",
      "ingest",
      "user-bulk",
      "user",
      "user",
      "user",
    ]);
    expect(recorded.acquires.every((call) => call.maxWaitMs === 4_000)).toBe(true);
  });

  it("omite maxWaitMs quando o cliente não define prazo", async () => {
    const recorded = recordingLimiter();
    const client = createRiotClient({
      apiKey: "k",
      fetch: scriptedFetch(json(SUMMONER)),
      limiter: recorded.limiter,
    });

    await client.getSummonerByPuuid({ region: "br1", puuid: "p", priority: "user" });

    expect(recorded.acquires[0]?.maxWaitMs).toBeUndefined();
  });

  it("devolve a resposta mesmo se observe ou block falharem", async () => {
    const observe = recordingLimiter("observe");
    const observed = await createRiotClient({
      apiKey: "k",
      fetch: scriptedFetch(json(SUMMONER, LIMIT_HEADERS)),
      limiter: observe.limiter,
    }).getSummonerByPuuid({ region: "br1", puuid: "p", priority: "user" });
    expect(observed.summonerLevel).toBe(30);

    const block = recordingLimiter("block");
    const fetchMock = scriptedFetch(
      status(429, { "Retry-After": "1", "X-Rate-Limit-Type": "application" }),
      json(SUMMONER),
    );
    const promise = createRiotClient({
      apiKey: "k",
      fetch: fetchMock,
      limiter: block.limiter,
      random: () => 0,
    }).getSummonerByPuuid({ region: "br1", puuid: "p", priority: "user" });
    await vi.runAllTimersAsync();
    await expect(promise).resolves.toMatchObject({ summonerLevel: 30 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(block.blocked).toEqual(["app:p:br1"]);
  });

  it("bloqueia app e método no escopo do host quando o 429 não diz o tipo", async () => {
    const recorded = recordingLimiter();
    const fetchMock = scriptedFetch(status(429, { "Retry-After": "1" }), json(["BR1_1"]));
    const promise = createRiotClient({
      apiKey: "k",
      fetch: fetchMock,
      limiter: recorded.limiter,
    }).getMatchIds({ region: "la1", puuid: "p", priority: "ingest" });
    await vi.runAllTimersAsync();
    await promise;

    expect(recorded.blocked).toEqual([
      "app:r:americas",
      `method:r:americas:${RIOT_METHOD.matchIds}`,
    ]);
  });

  it("propaga RiotBusyError com o caminho e não chama a Riot", async () => {
    const limiter: RateLimiter = {
      acquire() {
        return Promise.reject(new RiotBusyError());
      },
      observeAppLimit() {},
      observeMethodLimit() {},
      blockApp() {},
      blockMethod() {},
    };
    const fetchMock = scriptedFetch(json(SUMMONER));
    const client = createRiotClient({ apiKey: "k", fetch: fetchMock, limiter });

    await expect(
      client.getSummonerByPuuid({ region: "br1", puuid: "puuid-1", priority: "user" }),
    ).rejects.toMatchObject({
      name: "RiotBusyError",
      status: 429,
      local: true,
      path: "/lol/summoner/v4/summoners/by-puuid/puuid-1",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("propaga erro do acquire que não é prazo estourado", async () => {
    const recorded = recordingLimiter("acquire");
    const fetchMock = scriptedFetch(json(SUMMONER));
    const client = createRiotClient({ apiKey: "k", fetch: fetchMock, limiter: recorded.limiter });

    await expect(
      client.getSummonerByPuuid({ region: "br1", puuid: "p", priority: "user" }),
    ).rejects.toThrow("redis fora");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("escopo de host no scheduler padrão", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("faz ACCOUNT-V1 de br1 e la1 dividirem a vaga de r:americas", async () => {
    const fetchMock = scriptedFetch(json(ACCOUNT, { "X-App-Rate-Limit": "1:1" }), json(ACCOUNT));
    const client = createRiotClient({ apiKey: "k", fetch: fetchMock });

    await client.getAccountByPuuid({ region: "br1", puuid: "p", priority: "user" });
    const second = client.getAccountByPuuid({ region: "la1", puuid: "p", priority: "ingest" });

    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    await second;
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://americas.api.riotgames.com/riot/account/v1/accounts/by-puuid/p",
      expect.anything(),
    );
  });

  it("faz MATCH-V5 de br1 esperar a vaga aberta por la1", async () => {
    const fetchMock = scriptedFetch(
      json(["LA1_1"], { "X-App-Rate-Limit": "1:1" }),
      json(["BR1_1"]),
    );
    const client = createRiotClient({ apiKey: "k", fetch: fetchMock });

    await client.getMatchIds({ region: "la1", puuid: "p", priority: "ingest" });
    const second = client.getMatchIds({ region: "br1", puuid: "p", priority: "user" });

    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(second).resolves.toEqual(["BR1_1"]);
  });

  it("não deixa o limite de SUMMONER-V4 em br1 segurar la1 nem o ACCOUNT-V1", async () => {
    const fetchMock = scriptedFetch(
      json(SUMMONER, { "X-App-Rate-Limit": "1:10" }),
      json(SUMMONER),
      json(ACCOUNT),
    );
    const client = createRiotClient({ apiKey: "k", fetch: fetchMock });

    await client.getSummonerByPuuid({ region: "br1", puuid: "p", priority: "user" });
    const la1 = client.getSummonerByPuuid({ region: "la1", puuid: "p", priority: "user" });
    const account = client.getAccountByPuuid({ region: "br1", puuid: "p", priority: "user" });
    await vi.advanceTimersByTimeAsync(0);
    await Promise.all([la1, account]);

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("rejeita com RiotBusyError quando maxLimiterWaitMs vence", async () => {
    const fetchMock = scriptedFetch(json(SUMMONER, { "X-App-Rate-Limit": "1:10" }), json(SUMMONER));
    const client = createRiotClient({ apiKey: "k", fetch: fetchMock, maxLimiterWaitMs: 500 });

    await client.getSummonerByPuuid({ region: "br1", puuid: "puuid-1", priority: "user" });
    const failure = client
      .getSummonerByPuuid({ region: "br1", puuid: "puuid-1", priority: "user" })
      .then(
        () => "concedida",
        (error: unknown) => error,
      );

    await vi.advanceTimersByTimeAsync(500);
    await expect(failure).resolves.toMatchObject({
      name: "RiotBusyError",
      status: 429,
      local: true,
      path: "/lol/summoner/v4/summoners/by-puuid/puuid-1",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
