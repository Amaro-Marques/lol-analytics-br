import { describe, expect, it } from "vitest";
import { type IngestJob, jobIdFor } from "./jobs";

describe("jobIdFor", () => {
  it("não gera ids com ':', que o BullMQ recusa fora do formato legado", () => {
    const jobs: IngestJob[] = [
      { name: "match-ids", data: { region: "br1", puuid: "abc-DEF_1", depth: 0 } },
      { name: "match", data: { region: "br1", matchId: "BR1_3000000001", depth: 0 } },
    ];

    for (const job of jobs) {
      expect(jobIdFor(job)).not.toContain(":");
    }
  });

  it("gera a mesma chave para a mesma partida, independentemente da profundidade", () => {
    const shallow = jobIdFor({
      name: "match",
      data: { region: "br1", matchId: "BR1_1", depth: 0 },
    });
    const deep = jobIdFor({
      name: "match",
      data: { region: "br1", matchId: "BR1_1", depth: 1 },
    });

    expect(shallow).toBe(deep);
  });

  it("distingue a coleta de ids pela profundidade", () => {
    const shallow = jobIdFor({
      name: "match-ids",
      data: { region: "br1", puuid: "abc-DEF_1", depth: 0 },
    });
    const deep = jobIdFor({
      name: "match-ids",
      data: { region: "br1", puuid: "abc-DEF_1", depth: 1 },
    });

    expect(shallow).toBe("match-ids|br1|abc-DEF_1|0");
    expect(deep).toBe("match-ids|br1|abc-DEF_1|1");
    expect(shallow).not.toBe(deep);
  });

  it("não deixa uma coleta de ids e uma partida colidirem", () => {
    const matchIds = jobIdFor({
      name: "match-ids",
      data: { region: "br1", puuid: "BR1_1", depth: 0 },
    });
    const match = jobIdFor({
      name: "match",
      data: { region: "br1", matchId: "BR1_1", depth: 0 },
    });

    expect(matchIds).not.toBe(match);
  });

  it("não atribui chave à semente, que é disparada pelo agendador", () => {
    expect(jobIdFor({ name: "seed", data: { region: "br1" } })).toBeUndefined();
  });
});
