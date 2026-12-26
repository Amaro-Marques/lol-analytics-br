import { describe, expect, it } from "vitest";
import { RiotNetworkError } from "@lol/riot/errors";
import { jobIdFor } from "./ingestion/jobs";
import { createWorkerLogger, jobIdForLog, workerErrorCode } from "./log";

const PUUID = "puuid-secreto-xyz";

/** Mesmo formato do `DrizzleQueryError`: consulta, parâmetros na mensagem, stack e `params`. */
function drizzleQueryError(puuid: string, cause: Error): Error {
  const error = new Error(`Failed query: insert into players values ($1)\nparams: ${puuid}`, {
    cause,
  }) as Error & { query: string; params: string[] };
  error.query = "insert into players values ($1)";
  error.params = [puuid];
  error.stack = `Error: Failed query: insert into players values ($1)\nparams: ${puuid}\n    at query`;
  return error;
}

function uniqueViolation(puuid: string): Error {
  return Object.assign(new Error('duplicate key value violates unique constraint "players_pkey"'), {
    code: "23505",
    detail: `Key (puuid)=(${puuid}) already exists.`,
  });
}

function captureLogger(): { lines: string[]; logger: ReturnType<typeof createWorkerLogger> } {
  const lines: string[] = [];
  const logger = createWorkerLogger("worker-test", {
    write: (line: string) => {
      lines.push(line);
    },
  });
  return { lines, logger };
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
    const { lines, logger } = captureLogger();
    const error = drizzleQueryError(PUUID, uniqueViolation(PUUID));
    const jobId = jobIdFor({
      name: "match-ids",
      data: { region: "br1", puuid: PUUID, depth: 0 },
    });
    const code = workerErrorCode(error);

    logger.warn(
      { job: "match-ids", jobId, attempt: 1, err: error.message, code },
      "Tentativa de job falhou",
    );
    logger.error({ err: error }, "Erro no worker da ingestão");
    logger.fatal({ err: error }, "Falha ao iniciar o worker");

    const logged = lines.join("");
    expect(logged).not.toContain(PUUID);
    expect(logged).toContain("match-ids|br1|…|0");
    expect(logged).toContain("Failed query: insert into players values ($1)");
    expect(logged).toContain("23505");
    expect(lines[0]).toContain('"code":"23505"');
    expect(logged).not.toContain("params:");
    expect(logged).not.toContain("Key (puuid)=");
  });

  it("RiotNetworkError mantém ECONNRESET da causa, sem a mensagem da causa", () => {
    const { lines, logger } = captureLogger();
    const cause = Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
    const error = new RiotNetworkError(`/lol/match/v5/matches/by-puuid/${PUUID}/ids`, cause);

    logger.warn(
      {
        job: "match-ids",
        jobId: `match-ids|br1|${PUUID}|0`,
        attempt: 1,
        err: error.message,
        code: workerErrorCode(error),
      },
      "Tentativa de job falhou",
    );
    logger.error({ err: error }, "Erro no worker da ingestão");

    const logged = lines.join("");
    expect(logged).not.toContain(PUUID);
    expect(logged).toContain("ECONNRESET");
    expect(logged).toContain("/lol/match/v5/matches/by-puuid/…/ids");
    expect(logged).not.toContain("read ECONNRESET");
  });

  it("erro de consulta com ECONNREFUSED na causa registra o código", () => {
    const { lines, logger } = captureLogger();
    const cause = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), {
      code: "ECONNREFUSED",
    });
    const error = drizzleQueryError(PUUID, cause);

    logger.error({ err: error }, "Erro no worker da ingestão");
    logger.warn(
      {
        job: "match",
        jobId: "match|br1|BR1_1",
        attempt: 1,
        err: error.message,
        code: workerErrorCode(error),
      },
      "Tentativa de job falhou",
    );

    const logged = lines.join("");
    expect(logged).not.toContain(PUUID);
    expect(logged).toContain("ECONNREFUSED");
    expect(logged).toContain("Failed query: insert into players values ($1)");
    expect(logged).not.toContain("connect ECONNREFUSED");
  });

  it("parâmetro com quebra de linha não vaza no log", () => {
    const { lines, logger } = captureLogger();
    const leaked = `a\nb ${PUUID}`;
    const error = drizzleQueryError(leaked, uniqueViolation(PUUID));

    logger.warn(
      {
        job: "match-ids",
        jobId: `match-ids|br1|${PUUID}|0`,
        attempt: 1,
        err: error.message,
        code: "23505",
      },
      "Tentativa de job falhou",
    );
    logger.error({ err: error }, "Erro no worker da ingestão");

    const logged = lines.join("");
    expect(logged).not.toContain(PUUID);
    expect(logged).not.toContain("params:");
    expect(logged).toContain("Failed query: insert into players values ($1)");
    expect(logged).toContain("23505");
  });
});
