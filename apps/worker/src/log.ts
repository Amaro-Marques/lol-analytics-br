import pino, { type DestinationStream, type Logger } from "pino";

const MATCH_IDS_JOB_ID = /^match-ids\|([^|]+)\|[^|]+\|([^|]+)$/;
/** Postgres (23505), sistema (ECONNRESET) e biblioteca (CONNECT_TIMEOUT). */
const LOG_CODE = /^[A-Z0-9_]+$/;

/** jobId do log: o puuid da coleta de ids sai. A fila continua com o id inteiro. */
export function jobIdForLog(jobId: unknown): unknown {
  if (typeof jobId !== "string") return jobId;
  const match = MATCH_IDS_JOB_ID.exec(jobId);
  if (match === null) return jobId;
  return `match-ids|${match[1]}|…|${match[2]}`;
}

function cutFrom(text: string, marker: string, until?: string): string {
  const start = text.indexOf(marker);
  if (start === -1) return text;
  if (until === undefined) return text.slice(0, start);
  const end = text.indexOf(until, start + marker.length);
  if (end === -1) return text.slice(0, start);
  return text.slice(0, start) + text.slice(end);
}

/**
 * Tira parâmetros da consulta e o detail do Postgres, que podem trazer o puuid.
 * Na mensagem, o corte vai até o fim. No stack, para no primeiro `    at `.
 */
export function redactDbText(text: string, kind: "message" | "stack" = "message"): string {
  const until = kind === "stack" ? "\n    at " : undefined;
  return cutFrom(cutFrom(text, "\nparams: ", until), "\ndetail: ", until);
}

/** Código do erro ou da primeira causa que o tenha: Postgres, sistema ou biblioteca. */
export function workerErrorCode(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5; depth += 1) {
    if (typeof current !== "object" || current === null) return undefined;
    if ("code" in current && typeof current.code === "string" && LOG_CODE.test(current.code)) {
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
 * `err` do pino: mensagem e stack sem parâmetros nem detail. Mantém a consulta e o código.
 * A mensagem da causa não entra: pode trazer valor.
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
  if (typeof err.stack === "string") serialized.stack = redactDbText(err.stack, "stack");
  const query = queryOf(err);
  if (query !== undefined) serialized.query = query;
  const code = workerErrorCode(err);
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
