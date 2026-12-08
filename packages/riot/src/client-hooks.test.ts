import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRiotClient, type FetchLike, type ResponseEvent } from "./client";

describe("onResponse", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("informa status e caminho de cada resposta, inclusive o 429 repetido", async () => {
    const events: ResponseEvent[] = [];
    const replies = [
      new Response(null, { status: 429, headers: { "Retry-After": "1" } }),
      new Response(
        JSON.stringify({ puuid: "p", profileIconId: 1, revisionDate: 1, summonerLevel: 5 }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    ];
    let calls = 0;
    const fetch: FetchLike = async () => {
      const reply = replies[calls];
      calls += 1;
      if (reply === undefined) throw new Error("resposta inesperada");
      return reply;
    };

    const client = createRiotClient({
      apiKey: "k",
      fetch,
      onResponse: (event) => events.push(event),
    });
    const promise = client.getSummonerByPuuid({ region: "br1", puuid: "p", priority: "ingest" });
    await vi.runAllTimersAsync();
    await promise;

    expect(events.map((event) => event.status)).toEqual([429, 200]);
    expect(events[0]?.path).toBe("/lol/summoner/v4/summoners/by-puuid/p");
  });
});
