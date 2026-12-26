import { beforeEach, describe, expect, it, vi } from "vitest";
import ChampionPage from "./meta/[champion]/[[...lane]]/page";

// O status HTTP só é 404 se o notFound() sair da própria página, antes do Suspense. Por isso os
// testes chamam ChampionPage sem renderizar o conteúdo.

const mocks = vi.hoisted(() => ({
  patchInUse: vi.fn(),
  loadChampionIndex: vi.fn(),
  statsForPatch: vi.fn(),
  buildsForChampion: vi.fn(),
}));

vi.mock("@/lib/meta", () => ({
  patchInUse: mocks.patchInUse,
  statsForPatch: mocks.statsForPatch,
  buildsForChampion: mocks.buildsForChampion,
}));

vi.mock("@/lib/ddragon", () => ({
  loadChampionIndex: mocks.loadChampionIndex,
}));

vi.mock("@/lib/regions", () => ({ getDefaultRegion: () => "br1" }));

const ahri = { ddragonId: "Ahri", name: "Ahri" };

function open(champion: string, lane?: string[], query: Record<string, string | string[]> = {}) {
  return ChampionPage({
    params: Promise.resolve({ champion, lane }),
    searchParams: Promise.resolve(query),
  });
}

const redirectTo = (path: string) => ({ digest: `NEXT_REDIRECT;replace;${path};308;` });

const notFound = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };

describe("status da página de campeão", () => {
  beforeEach(() => {
    mocks.patchInUse.mockResolvedValue({ patch: "16.23", pending: null });
    mocks.loadChampionIndex.mockResolvedValue(new Map([[103, ahri]]));
  });

  it("responde 404 para nome e id que não existem", async () => {
    await expect(open("naoexiste")).rejects.toMatchObject(notFound);
    await expect(open("999999")).rejects.toMatchObject(notFound);
  });

  it("segue para o conteúdo quando o campeão existe", async () => {
    await expect(open("ahri")).resolves.toBeDefined();
    await expect(open("ahri", ["mid"], { build: "1", ordem: "jogada" })).resolves.toBeDefined();
  });

  it("redireciona com 308 antes do conteúdo quando o endereço não é o canônico", async () => {
    await expect(open("103")).rejects.toMatchObject(redirectTo("/meta/ahri"));
    await expect(open("Ahri", ["mid"])).rejects.toMatchObject(redirectTo("/meta/ahri/mid"));
    await expect(open("ahri", ["support"])).rejects.toMatchObject(redirectTo("/meta/ahri/sup"));
    await expect(
      open("ahri", undefined, { posicao: "utility", build: "abc", ordem: "jogada" }),
    ).rejects.toMatchObject(redirectTo("/meta/ahri/sup?ordem=jogada&build=abc"));
    // Presente basta, mesmo repetido ou sem valor conhecido.
    for (const posicao of ["", "nenhuma", ["mid", "top"]]) {
      await expect(open("ahri", undefined, { posicao })).rejects.toMatchObject(
        redirectTo("/meta/ahri"),
      );
    }
    // Nenhuma consulta de partidas antes do redirecionamento.
    expect(mocks.statsForPatch).not.toHaveBeenCalled();
    expect(mocks.buildsForChampion).not.toHaveBeenCalled();
  });

  it("não transforma id numérico em 404 quando o Data Dragon está fora", async () => {
    mocks.loadChampionIndex.mockResolvedValue(new Map());

    await expect(open("103")).resolves.toBeDefined();
    // A rota ainda ganha a grafia curta, sem sair do id.
    await expect(open("103", ["middle"])).rejects.toMatchObject(redirectTo("/meta/103/mid"));
    await expect(open("103", ["mid"])).resolves.toBeDefined();
  });

  it("com o índice vazio, um nome na URL é erro da página, não 404", async () => {
    mocks.loadChampionIndex.mockResolvedValue(new Map());

    for (const failure of [open("ahri"), open("ahri", ["mid"])]) {
      const error = await failure.then(
        () => null,
        (reason: unknown) => reason,
      );
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toMatchObject(notFound);
    }
  });

  it("responde 404 quando o banco ainda não tem patch", async () => {
    mocks.patchInUse.mockResolvedValue(null);

    await expect(open("ahri")).rejects.toMatchObject(notFound);
  });
});
