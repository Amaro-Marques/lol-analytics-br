import type { Database } from "@lol/db/ingestion";
import { RiotApiError, RiotNetworkError, RiotResponseError } from "@lol/riot/errors";
import { describe, expect, it } from "vitest";
import { DEFAULT_INGEST_CONFIG } from "../config";
import type { HandlerDeps } from "./handlers";
import { isPermanentError, runIngestJob } from "./run";

describe("isPermanentError", () => {
  it.each([400, 401, 403, 404])("trata %i da Riot como erro definitivo", (status) => {
    expect(isPermanentError(new RiotApiError(status, "/lol/x"))).toBe(true);
  });

  it.each([429, 500, 503])("deixa %i para nova tentativa da fila", (status) => {
    expect(isPermanentError(new RiotApiError(status, "/lol/x"))).toBe(false);
  });

  it("trata resposta fora do schema como definitiva", () => {
    expect(isPermanentError(new RiotResponseError("/lol/x", "campo ausente"))).toBe(true);
  });

  it("deixa falha de rede e erros inesperados para nova tentativa", () => {
    expect(isPermanentError(new RiotNetworkError("/lol/x", new Error("ECONNRESET")))).toBe(false);
    expect(isPermanentError(new Error("bug"))).toBe(false);
  });
});

describe("runIngestJob", () => {
  it("ignora região fora da lista, sem Riot e sem banco, inclusive na agregação", async () => {
    const warnings: Array<{ fields: Record<string, unknown>; message: string }> = [];
    const blocked = async (): Promise<never> => {
      throw new Error("não deveria chamar");
    };
    const deps: HandlerDeps = {
      db: new Proxy({} as Database, {
        get() {
          throw new Error("banco não deveria ser usado");
        },
      }),
      riot: {
        getLeagueEntries: blocked,
        getApexLeague: blocked,
        getMatchIds: blocked,
        getMatch: blocked,
        getMatchTimeline: blocked,
      },
      enqueue: blocked,
      enqueueMany: blocked,
      config: DEFAULT_INGEST_CONFIG,
      minTier: "DIAMOND",
      now: () => new Date("2026-12-05T12:00:00Z"),
      itemGroups: blocked,
      regions: new Set(["br1"]),
      log: {
        warn(fields, message) {
          warnings.push({ fields, message });
        },
      },
    };

    await runIngestJob(deps, { name: "aggregate", data: { region: "kr" } });
    await runIngestJob(deps, {
      name: "match-ids",
      data: { region: "kr", puuid: "p1", depth: 0 },
    });

    expect(warnings).toEqual([
      {
        fields: { region: "kr", job: "aggregate" },
        message: "Região fora de INGEST_REGIONS; job ignorado",
      },
      {
        fields: { region: "kr", job: "match-ids" },
        message: "Região fora de INGEST_REGIONS; job ignorado",
      },
    ]);
  });
});
