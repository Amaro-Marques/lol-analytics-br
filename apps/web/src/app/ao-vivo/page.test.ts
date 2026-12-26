import { afterEach, describe, expect, it, vi } from "vitest";
import { NOT_FOUND_METADATA } from "@/lib/not-found-metadata";
import { generateMetadata } from "./page";

// A página importa a busca e o ao vivo; o título só depende da flag.
vi.mock("@/components/riot-id-search", () => ({ RiotIdSearch: () => null }));

describe("título de /ao-vivo", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("desligado, é o da 404 e não o da partida ao vivo", () => {
    vi.stubEnv("LIVE_GAME_ENABLED", "false");
    expect(generateMetadata()).toEqual(NOT_FOUND_METADATA);
  });

  it("ligado, é o da partida ao vivo", () => {
    vi.stubEnv("LIVE_GAME_ENABLED", "true");
    expect(generateMetadata()).toMatchObject({ title: "Partida ao vivo | LoL Analytics BR" });
  });
});
