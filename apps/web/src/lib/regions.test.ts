import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import LiveGamePage, {
  generateMetadata as liveMetadata,
} from "@/app/invocador/[region]/[gameName]/[tagLine]/ao-vivo/page";
import ProfilePage, {
  generateMetadata as profileMetadata,
} from "@/app/invocador/[region]/[gameName]/[tagLine]/page";
import { RiotIdSearch } from "@/components/riot-id-search";
import { getDefaultRegion, getServedRegions, resolveServedRegion, servedRegionId } from "./regions";

vi.mock("./riot", () => {
  const forbidden = () => {
    throw new Error("a Riot não deveria ser chamada");
  };
  return {
    getRiotClient: forbidden,
    getVisitRiotClient: forbidden,
    getLiveRiotClient: forbidden,
    getLiveBulkRiotClient: forbidden,
  };
});

function stubIngestRegions(regions: string): void {
  vi.stubEnv("RIOT_API_KEY", "RGAPI-test-key");
  vi.stubEnv("DATABASE_URL", "postgres://lol:lol@localhost:5432/lol_analytics");
  vi.stubEnv("REDIS_URL", "redis://localhost:6379");
  vi.stubEnv("INGEST_REGIONS", regions);
}

function isNotFound(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    error.digest === "NEXT_HTTP_ERROR_FALLBACK;404"
  );
}

function optionValues(html: string): string[] {
  return [...html.matchAll(/<option value="([^"]*)"/g)].map((match) => match[1] ?? "");
}

describe("getServedRegions", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("lê INGEST_REGIONS pelo parse do servidor e memoriza o resultado", () => {
    stubIngestRegions(" BR1, kr ,br1,, ");
    const first = getServedRegions();
    const second = getServedRegions();
    expect(first).toEqual(["br1", "kr"]);
    expect(second).toBe(first);
  });

  it("a região padrão é a primeira da lista, e trocar a env relê", () => {
    stubIngestRegions("kr,br1");
    expect(getServedRegions()).toEqual(["kr", "br1"]);
    expect(getDefaultRegion()).toBe("kr");
  });

  it("com INGEST_REGIONS=br1, kr é conhecida e não atendida; xx9 é desconhecida", () => {
    stubIngestRegions("br1");
    expect(resolveServedRegion("br1")).toEqual({ status: "served", region: "br1" });
    expect(servedRegionId("br1")).toBe("br1");
    expect(resolveServedRegion("kr")).toEqual({ status: "unsupported", region: "kr" });
    expect(servedRegionId("kr")).toBeNull();
    expect(resolveServedRegion("KR")).toEqual({ status: "unsupported", region: "kr" });
    expect(resolveServedRegion("BR1")).toEqual({ status: "served", region: "br1" });
    expect(servedRegionId("BR1")).toBe("br1");
    expect(resolveServedRegion("xx9")).toEqual({ status: "unknown" });
    expect(resolveServedRegion("oc1")).toEqual({ status: "unsupported", region: "oc1" });
  });

  it("recusa INGEST_REGIONS com região do cluster sea", () => {
    stubIngestRegions("oc1");
    expect(() => getServedRegions()).toThrow(/INGEST_REGIONS/);
  });
});

describe("seletor de região", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("com INGEST_REGIONS=br1, lista só br1", () => {
    stubIngestRegions("br1");
    const html = renderToStaticMarkup(
      createElement(RiotIdSearch, { variant: "hero", id: "teste-seletor" }),
    );
    expect(optionValues(html)).toEqual(["br1"]);
    expect(html).toContain("Brasil");
  });

  it("lista as regiões servidas na ordem da env e ignora um default fora da lista", () => {
    stubIngestRegions("kr,euw1");
    const html = renderToStaticMarkup(
      createElement(RiotIdSearch, {
        variant: "bar",
        id: "teste-ordem",
        defaultRegion: "na1",
      }),
    );
    expect(optionValues(html)).toEqual(["kr", "euw1"]);
    expect(html).toContain('value="kr" selected=""');
  });
});

describe("rotas de invocador", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("com INGEST_REGIONS=br1, /invocador/kr responde 404 sem chamar a Riot", async () => {
    stubIngestRegions("br1");
    const params = Promise.resolve({ region: "kr", gameName: "Nome", tagLine: "BR1" });
    await expect(ProfilePage({ params })).rejects.toSatisfy(isNotFound);
    await expect(profileMetadata({ params })).resolves.toEqual({
      title: "Nome#BR1 | LoL Analytics BR",
    });
  });

  it("com INGEST_REGIONS=br1, /invocador/BR1 não responde 404", async () => {
    stubIngestRegions("br1");
    await expect(
      ProfilePage({
        params: Promise.resolve({ region: "BR1", gameName: "Nome", tagLine: "BR1" }),
      }),
    ).resolves.toBeTruthy();
  });

  it("com INGEST_REGIONS=br1, /invocador/br1 não responde 404 por causa da região", async () => {
    stubIngestRegions("br1");
    await expect(
      ProfilePage({
        params: Promise.resolve({ region: "br1", gameName: "Nome", tagLine: "BR1" }),
      }),
    ).resolves.toBeTruthy();
  });

  it("com a partida ao vivo ligada, região não servida responde 404 sem chamar a Riot", async () => {
    stubIngestRegions("br1");
    vi.stubEnv("LIVE_GAME_ENABLED", "true");
    const params = Promise.resolve({ region: "kr", gameName: "Nome", tagLine: "BR1" });
    await expect(LiveGamePage({ params })).rejects.toSatisfy(isNotFound);
    await expect(liveMetadata({ params })).resolves.toEqual({
      title: "Partida de Nome#BR1 | LoL Analytics BR",
    });
  });

  it("região desconhecida no perfil continua 404", async () => {
    stubIngestRegions("br1");
    await expect(
      ProfilePage({
        params: Promise.resolve({ region: "xx9", gameName: "Nome", tagLine: "BR1" }),
      }),
    ).rejects.toSatisfy(isNotFound);
  });
});
