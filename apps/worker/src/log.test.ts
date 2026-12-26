import { describe, expect, it } from "vitest";
import { jobIdFor } from "./ingestion/jobs";
import { createWorkerLogger, jobIdForLog } from "./log";

const PUUID = "puuid-secreto-xyz";

/** Mesmo formato do `DrizzleQueryError`: consulta, parâmetros na mensagem, stack e `params`. */
function drizzleQueryError(puuid: string): Error {
  const cause = Object.assign(
    new Error('duplicate key value violates unique constraint "players_pkey"'),
    {
      code: "23505",
      detail: `Key (puuid)=(${puuid}) already exists.`,
    },
  );
  const error = new Error(`Failed query: insert into players values ($1)\nparams: ${puuid}`, {
    cause,
  }) as Error & { query: string; params: string[] };
  error.query = "insert into players values ($1)";
  error.params = [puuid];
  error.stack = `Error: Failed query: insert into players values ($1)\nparams: ${puuid}\n    at query`;
  return error;
}

describe("log do worker sem puuid", () => {
  it("o jobId da fila continua com o puuid; o do log não", () => {
    const jobId = jobIdFor({
      name: "match-ids",
      data: { region: "br1", puuid: PUUID, depth: 0 },
    });
    expect(jobId).toBe(`match-ids|br1|${PUUID}|0`);
    expect(jobIdForLog(jobId)).toBe("match-ids|br1|…|0");
    expect(jobIdForLog("match|br1|BR1_3000000001")).toBe("match|br1|BR1_3000000001");
  });

  it("DrizzleQueryError e job match-ids falho não levam o puuid; o código do Postgres aparece", () => {
    const lines: string[] = [];
    const logger = createWorkerLogger("worker-test", {
      write: (line: string) => {
        lines.push(line);
      },
    });
    const error = drizzleQueryError(PUUID);
    const jobId = jobIdFor({
      name: "match-ids",
      data: { region: "br1", puuid: PUUID, depth: 0 },
    });

    logger.warn(
      { job: "match-ids", jobId, attempt: 1, err: error.message },
      "Tentativa de job falhou",
    );
    logger.error({ err: error }, "Erro no worker da ingestão");
    logger.fatal({ err: error }, "Falha ao iniciar o worker");

    const logged = lines.join("");
    expect(logged).not.toContain(PUUID);
    expect(logged).toContain("match-ids|br1|…|0");
    expect(logged).toContain("Failed query: insert into players values ($1)");
    expect(logged).toContain("23505");
    expect(logged).not.toContain("params:");
    expect(logged).not.toContain("Key (puuid)=");
  });
});
