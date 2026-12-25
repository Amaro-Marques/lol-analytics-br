import { createElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { generateMetadata as layoutMetadata } from "./layout";
import ChampionPage, {
  generateMetadata as championMetadata,
} from "./meta/[champion]/[[...lane]]/page";
import MetaPage, { generateMetadata as metaMetadata } from "./meta/page";
import HomePage from "./page";

const mocks = vi.hoisted(() => ({
  connection: vi.fn(async () => {}),
  patchInUse: vi.fn(
    async (_region?: string): Promise<{ patch: string; pending: string | null } | null> => ({
      patch: "16.23",
      pending: null,
    }),
  ),
  statsForPatch: vi.fn(async (_patch: string, _region?: string) => [
    {
      role: "MIDDLE",
      championId: 103,
      games: 400,
      wins: 220,
      winRate: 0.55,
      pickRate: 0.12,
      wilsonLower: 0.5,
    },
  ]),
  buildsForChampion: vi.fn(async (_championId: number, _patch: string, _region?: string) => []),
}));

vi.mock("@/lib/meta", () => ({
  patchInUse: mocks.patchInUse,
  statsForPatch: mocks.statsForPatch,
  buildsForChampion: mocks.buildsForChampion,
}));

vi.mock("@/lib/ddragon", () => ({
  loadChampionIndex: async () =>
    new Map([
      [
        103,
        {
          ddragonId: "Ahri",
          name: "Ahri",
          title: "",
          icon: "",
          splash: "",
          tags: [],
          attack: 0,
          magic: 0,
        },
      ],
    ]),
  loadChampionAbilities: async () => [],
  loadItemIndex: async () => new Map(),
  loadRuneTrees: async () => [],
  loadSpellIndex: async () => new Map(),
  runeIndexFrom: () => new Map(),
}));

vi.mock("next/server", () => ({ connection: mocks.connection }));
vi.mock("next/font/google", () => ({
  Barlow: () => ({ variable: "" }),
  Barlow_Condensed: () => ({ variable: "" }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { readonly href: string; readonly children?: ReactNode }) =>
    createElement("a", { href }, children),
}));
vi.mock("next/image", () => ({
  default: () => createElement("img", { alt: "" }),
}));
vi.mock("@/components/patch-highlights", () => ({
  PatchHighlights: () => null,
  PatchHighlightsLoading: () => null,
}));

function stubIngestRegions(regions: string): void {
  vi.stubEnv("RIOT_API_KEY", "RGAPI-test-key");
  vi.stubEnv("DATABASE_URL", "postgres://lol:lol@localhost:5432/lol_analytics");
  vi.stubEnv("REDIS_URL", "redis://localhost:6379");
  vi.stubEnv("INGEST_REGIONS", regions);
}

/** O seletor lista todas as regiões servidas; o resto da página fala só da região dos dados. */
function pageText(element: ReactElement): string {
  return renderToStaticMarkup(element).replace(/<select[\s\S]*?<\/select>/g, "");
}

async function metaText(): Promise<string> {
  return pageText(await MetaPage({ searchParams: Promise.resolve({ lane: "mid" }) }));
}

const championParams = () => Promise.resolve({ champion: "ahri", lane: ["mid"] });

/** A página devolve um Suspense; o teste resolve o componente assíncrono de dentro dele. */
async function championText(): Promise<string> {
  const page = await ChampionPage({ params: championParams(), searchParams: Promise.resolve({}) });
  const content = (page.props as { children: ReactElement }).children;
  const render = content.type as (props: unknown) => Promise<ReactElement>;
  return pageText(await render(content.props));
}

const cases = [
  { regions: "br1", region: "br1", name: "Brasil", of: "do Brasil", in: "no Brasil" },
  {
    regions: "kr,br1",
    region: "kr",
    name: "Coreia do Sul",
    of: "da Coreia do Sul",
    in: "na Coreia do Sul",
  },
];

describe.each(cases)("nome da região com INGEST_REGIONS=$regions", (expected) => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  function expectOnlyThisRegion(text: string): void {
    if (expected.region !== "br1") expect(text).not.toContain("Brasil");
  }

  function expectQueriesFor(region: string): void {
    expect(mocks.patchInUse.mock.calls).toEqual([[region]]);
    expect(mocks.statsForPatch.mock.calls).toEqual([["16.23", region]]);
  }

  it("na home, com e sem partida ao vivo", () => {
    stubIngestRegions(expected.regions);
    for (const [flag, start] of [
      ["false", "Elo e campeões"],
      ["true", "Elo, campeões e partida ao vivo"],
    ] as const) {
      vi.stubEnv("LIVE_GAME_ENABLED", flag);
      const text = pageText(createElement(HomePage));
      expect(text).toContain(`${start} de qualquer invocador ${expected.of}<`);
      expectOnlyThisRegion(text);
    }
  });

  it("na descrição do site, depois de esperar a requisição", async () => {
    stubIngestRegions(expected.regions);
    const metadata = await layoutMetadata();
    expect(mocks.connection).toHaveBeenCalledOnce();
    expect(metadata).toEqual({
      title: "LoL Analytics BR",
      description: `Tier list, perfil de invocador e partida ao vivo de League of Legends para jogadores ${expected.of}.`,
    });
  });

  it("na tier list, com a consulta na mesma região do texto", async () => {
    stubIngestRegions(expected.regions);
    const text = await metaText();
    expect(text).toContain(`Patch 16.23, ranqueada solo/duo ${expected.in}<`);
    expectOnlyThisRegion(text);
    expectQueriesFor(expected.region);
    expect(metaMetadata().description).toMatch(new RegExp(` ${expected.in}\\.$`));
  });

  it("na tier list ainda sem patch", async () => {
    stubIngestRegions(expected.regions);
    mocks.patchInUse.mockResolvedValueOnce(null);
    const text = await metaText();
    expect(text).toContain(`${expected.name}, ainda sem patch com estatísticas`);
    expectOnlyThisRegion(text);
  });

  it("na página do campeão, com as consultas na mesma região do texto", async () => {
    stubIngestRegions(expected.regions);
    const text = await championText();
    expect(text).toContain(`Patch 16.23, ranqueada solo/duo ${expected.in}<`);
    expectOnlyThisRegion(text);
    expectQueriesFor(expected.region);
    expect(mocks.buildsForChampion.mock.calls).toEqual([[103, "16.23", expected.region]]);
  });

  it("nos metadados do campeão", async () => {
    stubIngestRegions(expected.regions);
    const metadata = await championMetadata({
      params: championParams(),
      searchParams: Promise.resolve({}),
    });
    expect(mocks.patchInUse.mock.calls).toEqual([[expected.region]]);
    expect(metadata.description).toBe(
      `Runas, itens, feitiços, ordem de habilidades e tier de Ahri no Meio ${expected.in}.`,
    );
  });
});

describe("aviso de patch novo", () => {
  const notice = "O patch 16.24 já saiu. Mostramos o 16.23 até haver partidas suficientes.";

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it.each([
    ["na tier list", metaText],
    ["na página do campeão", championText],
  ])("%s, só quando o patch mais novo ainda não tem amostra", async (_where, render) => {
    stubIngestRegions("br1");
    expect(await render()).not.toContain("já saiu");

    mocks.patchInUse.mockResolvedValueOnce({ patch: "16.23", pending: "16.24" });
    const text = await render();
    expect(text).toContain(notice);
    expect(text).toContain("Patch 16.23, ranqueada solo/duo no Brasil");
  });
});
