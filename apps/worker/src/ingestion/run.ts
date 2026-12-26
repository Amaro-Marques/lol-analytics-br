import { RiotApiError, RiotResponseError } from "@lol/riot/errors";
import type { HandlerDeps } from "./handlers";
import { handleMatch, handleMatchIds, handleSeed } from "./handlers";
import { aggregateRegion } from "../aggregation/aggregate";
import type { IngestJob } from "./jobs";

/**
 * Executa um passo do pipeline. Os erros propagam: quem decide entre tentar de novo e desistir é
 * a fila, com `isPermanentError`.
 */
export async function runIngestJob(deps: HandlerDeps, job: IngestJob): Promise<void> {
  if (!deps.regions.has(job.data.region)) {
    deps.log.warn(
      { region: job.data.region, job: job.name },
      "Região fora de INGEST_REGIONS; job ignorado",
    );
    return;
  }

  switch (job.name) {
    case "seed":
      await handleSeed(deps, job.data.region);
      return;
    case "match-ids":
      await handleMatchIds(deps, job.data);
      return;
    case "match":
      await handleMatch(deps, job.data);
      return;
    case "aggregate":
      await aggregateRegion(deps.db, job.data.region, deps.config.minSampleGames, deps.itemGroups);
      return;
  }
}

/**
 * Erro que nova tentativa não resolve: 4xx da Riot, exceto 429 (limite, que volta depois), e
 * resposta com formato inesperado. 5xx e falhas de rede já foram repetidas pelo cliente.
 */
export function isPermanentError(error: unknown): boolean {
  if (error instanceof RiotApiError) {
    return error.status >= 400 && error.status < 500 && error.status !== 429;
  }
  return error instanceof RiotResponseError;
}
