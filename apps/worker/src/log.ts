import pino, { type DestinationStream, type Logger } from "pino";

const MATCH_IDS_JOB_ID = /^match-ids\|([^|]+)\|[^|]+\|([^|]+)$/;
const PG_CODE = /^[0-9A-Z]{5}$/;

/** jobId do log: o puuid da coleta de ids sai. A fila continua com o id inteiro. */
export function jobIdForLog(jobId: unknown): unknown {
  if (typeof jobId !== "string") return jobId;
  const match = MATCH_IDS_JOB_ID.exec(jobId);
  if (match === null) return jobId;
  return `match-ids|${match[1]}|…|${match[2]}`;
}

/** Tira parâmetros da consulta e o detail do Postgres, que podem trazer o puuid. */
export function redactDbText(text: string): string {
  return text.replace(/\nparams: [^\n]*/g, "").replace(/\ndetail: [^\n]*/gi, "");
}

function postgresCode(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5; depth += 1) {
    if (typeof current !== "object" || current === null) return undefined;
    if ("code" in current && typeof current.code === "string" && PG_CODE.test(current.code)) {
      return current.code;
    }
    current = "cause" in current ? current.cause : undefined;
  }
  return undefined;
}

function queryOf(error: Error): string | undefined {
  return "query" in error && typeof error.query === "string" ? error.query : undefined;
}

/**
 * `err` do pino: mensagem e stack sem parâmetros nem detail. Mantém a consulta e o código
 * do Postgres. `err: error.message` também passa por aqui.
 */
export function serializeWorkerErr(err: unknown): unknown {
  if (typeof err === "string") return redactDbText(err);
  if (!(err instanceof Error)) return err;

  const serialized: {
    type: string;
    message: string;
    stack?: string;
    query?: string;
    code?: string;
  } = {
    type: err.name,
    message: redactDbText(err.message),
  };
  if (typeof err.stack === "string") serialized.stack = redactDbText(err.stack);
  const query = queryOf(err);
  if (query !== undefined) serialized.query = query;
  const code = postgresCode(err);
  if (code !== undefined) serialized.code = code;
  return serialized;
}

/** Logger do worker: um ponto só para tirar dado do jogador do `err` e do `jobId`. */
export function createWorkerLogger(name: string, destination?: DestinationStream): Logger {
  const options = {
    name,
    level: "info" as const,
    serializers: {
      err: serializeWorkerErr,
      jobId: jobIdForLog,
    },
  };
  return destination === undefined ? pino(options) : pino(options, destination);
}
